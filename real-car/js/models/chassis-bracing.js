/* Real Car — js/models/chassis-bracing.js: the bracing and the cage a
 * tune carries, as geometry on the car itself, measured off its own shell
 * the way js/models/roll-cage.js measures a cage.
 *
 * Four fitting levels, one slot in the catalogue (js/parts/cage.js):
 *   1  a strut brace across the engine bay, between the front turrets
 *   2  body reinforcement: rails under the sills between the axles
 *   3  a rear hoop (js/models/roll-cage.js, without the front bars)
 *   4  the competition cage (roll-cage.js with its full layout)
 * Levels 1 and 2 are built here from the car's own vertices and wheel
 * positions; levels 3 and 4 are roll-cage.js's own fitting, so the bars
 * keep clear of the seats and heads exactly as a bought cage does.
 *
 * What the shell does not draw is measured around, not through: no model
 * draws its floor pan or the centre of its engine bay in the body meshes,
 * and the bonnet is its own panel, so the brace hangs under the lowest
 * skin over its span and steps down until it clears what the bay already
 * holds (the engine, the bonnet's lining), and takes no place at all
 * when there is no clear line.
 *
 * RC.models.chassisBracing = {
 *   apply(root, level)   put this level's geometry on the car (0 takes it off)
 *   level(root)          the level on the car now, 0 for none
 *   sync(root, tuneId)   per frame from js/car.js: the level his tune fits,
 *                        unless the workshop is previewing a candidate
 *   protection(root)     the share of stock rollover landing damage left
 *   dispose(root)        take it all off
 * }
 * One owner per car: the workshop's preview and the road both go through
 * apply(), so a candidate never doubles the fitted geometry.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.chassisBracing = (function () {
  'use strict';

  var V = THREE.Vector3;
  var records = new WeakMap();
  var BAR_R = 0.017;
  /* opening panels that move are not structure to bolt to; the bonnet
   * stays in the measure — it is shut whenever a fitting is measured.
   * Skin meshes are named body, body-paint, or a panel's own cut of them
   * (hood-body-paint once the panels are cut, js/models/sedan-parts.js) */
  var OPENING = /door|trunk|boot|bumper/i;
  var SKIN = /(^|-)body(-paint)?$/;
  /* the share of a stock rollover's landing damage each level still lets
   * through: a braced shell and a caged cabin deform less */
  var PROTECT = [1, 0.95, 0.9, 0.65, 0.45];

  function of(root) { return (root && records.get(root)) || null; }
  function level(root) { var r = of(root); return r ? r.level : 0; }
  /* only a fitting that was actually built saves anything; the level is
   * remembered either way so a car with no room is not re-measured every
   * frame */
  function protection(root) {
    var r = of(root);
    return r && r.built ? PROTECT[r.level] || 1 : 1;
  }

  /* ---- measuring: every number is read off the car itself ---- */

  function vertices(root, test) {
    root.updateWorldMatrix(true, true);
    var rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    var out = [];
    root.traverse(function (o) {
      if (!o.isMesh || !test(o)) return;
      var at = o.geometry.attributes.position;
      if (!at) return;
      var v = new V();
      for (var i = 0; i < at.count; i++) {
        v.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld).applyMatrix4(rootInv);
        out.push(v.clone());
      }
    });
    return out;
  }

  function underWheel(o, root) {
    for (var a = o; a && a !== root; a = a.parent) {
      if (a.userData && a.userData.radius) return true;
    }
    return false;
  }

  /* the fixed shell and its shut bonnet: what a brace may hang under */
  function skinOf(root) {
    var pts = vertices(root, function (o) {
      if (!SKIN.test(o.name || '')) return false;
      for (var a = o.parent; a && a !== root; a = a.parent) {
        if (OPENING.test(a.name || '')) return false;
      }
      return true;
    });
    return pts.length >= 100 ? pts : null;
  }

  /* what already fills the bay and the underbody: everything else that
   * is not a wheel, so a new bar goes round it instead of through it */
  function obstaclesOf(root) {
    return vertices(root, function (o) {
      if (SKIN.test(o.name || '')) return false;
      if (o.name === 'contact-shadow') return false;
      return !underWheel(o, root);
    });
  }

  function wheelsOf(root) {
    var out = [];
    root.updateWorldMatrix(true, true);
    root.traverse(function (n) {
      if (!n.userData || !n.userData.radius) return;
      if (!n.userData.spin && n.userData.front === undefined) return;
      var p = root.worldToLocal(n.getWorldPosition(new V()));
      out.push({ x: p.x, y: p.y, z: p.z, radius: n.userData.radius });
    });
    return out;
  }

  /* the node the shell hangs on, so the bracing follows the body's own
   * tilt and shake: the cabin's model when one is fitted, else the body
   * mesh's own parent */
  function modelOf(root) {
    var M = RC.models;
    var occ = M.cabinOccupants && M.cabinOccupants.of && M.cabinOccupants.of(root);
    if (occ && occ.model) return occ.model;
    var body = root.getObjectByName('body');
    if (body && body.parent) return body.parent;
    var door = root.getObjectByName('doorLeft');
    if (door && door.parent) return door.parent;
    return root;
  }

  /* ---- building ---- */

  function tube(a, b, r, material) {
    var along = new V().subVectors(b, a), len = along.length();
    if (len < 1e-6) return null;
    var mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10, 1), material);
    mesh.position.copy(a).addScaledVector(along, 0.5);
    mesh.quaternion.setFromUnitVectors(new V(0, 1, 0), along.normalize());
    return mesh;
  }

  /* weld the loose meshes into one draw per material, and give the
   * sources back (the roll-cage pattern) */
  function weld(g) {
    var old = [];
    g.traverse(function (o) { if (o.isMesh) old.push(o.geometry); });
    RC.models.cockpit.weld(g);
    old.forEach(function (geo) { if (geo) geo.dispose(); });
  }

  /* one fitting's geometry, in the model's frame, on the car. The bars'
   * centre lines stay on the group (userData.bars, in the root's frame)
   * so a check can measure clearances without measuring the car again */
  function build(root, bars, plates, joints) {
    var model = modelOf(root);
    root.updateWorldMatrix(true, true);
    var toModel = new THREE.Matrix4().copy(model.matrixWorld).invert().multiply(root.matrixWorld);
    function tm(p) { return p.clone().applyMatrix4(toModel); }
    var steel = RC.cabinMaterials().plastic;
    var g = new THREE.Group();
    g.name = 'chassis-bracing';
    g.userData.bars = bars;
    bars.forEach(function (b) {
      var mesh = tube(tm(b[0]), tm(b[1]), b[2] || BAR_R, steel);
      if (mesh) g.add(mesh);
    });
    plates.forEach(function (p) {
      var at = tm(new V(p[0], p[1], p[2]));
      g.add(RC.models.cockpit.rounded(0.11, 0.014, 0.11, 0.004, steel, at.x, at.y, at.z));
    });
    joints.forEach(function (p) {
      var mesh = new THREE.Mesh(new THREE.SphereGeometry(BAR_R * 1.4, 8, 6), steel);
      mesh.position.copy(tm(p));
      g.add(mesh);
    });
    if (!g.children.length) return null;
    model.add(g);
    root.updateWorldMatrix(true, true);
    weld(g);
    /* nothing here stops a bullet or takes a dent: the skin round it does.
     * workshopHardware keeps the workshop's cutaway from turning the
     * fitting itself to glass — it is what the cutaway exists to show */
    g.traverse(function (o) {
      if (!o.isMesh) return;
      o.raycast = function () {};
      o.userData.noDent = true;
      o.userData.workshopHardware = true;
    });
    return g;
  }

  /* the skin's top near a station, in a narrow band across x */
  function topAt(pts, x, z, halfX, back, fore) {
    for (var round = 0; round < 3; round++) {
      var w = halfX + round * 0.09, best = null;
      for (var i = 0; i < pts.length; i++) {
        var p = pts[i];
        if (p.z > z + back || p.z < z - fore) continue;
        if (Math.abs(p.x - x) > w) continue;
        if (best === null || p.y > best) best = p.y;
      }
      if (best !== null) return best;
    }
    return null;
  }

  /* level 1: a brace between the front turrets. It hangs under the
   * lowest skin over its whole span — the bonnet over the centre, the
   * wing tops over the ends — and steps down from there until it clears
   * whatever the bay already holds (the engine, the bonnet's own
   * lining), on drop links with foot plates inboard of the front wheels.
   * No clear line means no brace. Obstacles are surfaces, not solids, so
   * the test is the distance to the bar, not a ceiling over the bay. */
  function strutBrace(root, skin, obs, wheels) {
    var frontZ = Infinity, wx = 0, wheelTop = -Infinity;
    wheels.forEach(function (w) {
      if (w.z < frontZ) frontZ = w.z;
    });
    wheels.forEach(function (w) {
      if (w.z < frontZ + 0.3) {
        wx = Math.max(wx, Math.abs(w.x));
        wheelTop = Math.max(wheelTop, w.y + w.radius);
      }
    });
    if (!isFinite(frontZ) || !wx) return null;
    var turretX = Math.max(0.28, wx - 0.17), z = frontZ;
    var skinMin = Infinity;
    for (var k = 0; k <= 8; k++) {
      var x = -turretX + (2 * turretX * k) / 8;
      var top = topAt(skin, x, z, 0.09, 0.10, 0.35);
      if (top !== null && top < skinMin) skinMin = top;
    }
    if (skinMin === Infinity) return null;
    var hi = skinMin - BAR_R - 0.035, lo = wheelTop + 0.04;
    if (hi < lo) return null;
    /* what the bar must keep clear of, near its line */
    var near = obs.filter(function (p) {
      return Math.abs(p.x) <= turretX + 0.1 && Math.abs(p.z - z) <= 0.25 &&
        p.y <= hi + 0.1 && p.y >= lo - 0.1;
    });
    function clear(barY) {
      for (var i = 0; i < near.length; i++) {
        var p = near[i];
        var dx = Math.max(Math.abs(p.x) - turretX, 0), dy = p.y - barY, dz = p.z - z;
        if (dx * dx + dy * dy + dz * dz < (BAR_R + 0.02) * (BAR_R + 0.02)) return false;
      }
      return true;
    }
    var barY = null;
    for (var y = hi; y >= lo; y -= 0.01) {
      if (clear(y)) { barY = y; break; }
    }
    if (barY === null) return null;
    var footY = barY - 0.13;
    var bars = [], plates = [], joints = [];
    bars.push([new V(-turretX, barY, z), new V(turretX, barY, z)]);
    [-1, 1].forEach(function (s) {
      bars.push([new V(s * turretX, barY, z), new V(s * turretX, footY, z)]);
      plates.push([s * turretX, footY - 0.007, z]);
      joints.push(new V(s * turretX, barY, z));
    });
    return build(root, bars, plates, joints);
  }

  /* level 2: reinforcement under the sills — a rail along each side
   * between the axles, a cross brace at the middle, and short links up
   * to the sill line at the ends. No model draws its floor pan, so the
   * rails tuck in under the measured sill bottom, inboard of the widest
   * skin, where the sills still hide them from the side. */
  function bodyBraces(root, skin, wheels) {
    var frontZ = Infinity, rearZ = -Infinity;
    wheels.forEach(function (w) {
      if (w.z < frontZ) frontZ = w.z;
      if (w.z > rearZ) rearZ = w.z;
    });
    if (!isFinite(frontZ) || !(rearZ > frontZ + 1)) return null;
    var z0 = frontZ + 0.35, z1 = rearZ - 0.35;
    if (!(z1 > z0 + 0.5)) return null;
    var mid = (z0 + z1) / 2, sideX = 0, sillY = Infinity, found = false;
    skin.forEach(function (p) {
      if (p.z < z0 || p.z > z1) return;
      found = true;
      var a = Math.abs(p.x);
      if (a > sideX) sideX = a;
    });
    if (!found || !sideX) return null;
    skin.forEach(function (p) {
      if (p.z < z0 || p.z > z1) return;
      if (Math.abs(p.x) >= sideX * 0.55 && p.y < sillY) sillY = p.y;
    });
    if (!isFinite(sillY)) return null;
    var railX = Math.max(0.2, sideX - 0.13), railY = sillY + 0.06, linkY = railY + 0.12;
    var bars = [], plates = [], joints = [];
    [-1, 1].forEach(function (s) {
      bars.push([new V(s * railX, railY, z0), new V(s * railX, railY, z1)]);
      [z0, z1].forEach(function (z) {
        bars.push([new V(s * railX, railY, z), new V(s * railX, linkY, z)]);
        plates.push([s * railX, linkY + 0.007, z]);
      });
      joints.push(new V(s * railX, railY, mid));
    });
    bars.push([new V(-railX, railY, mid), new V(railX, railY, mid)]);
    return build(root, bars, plates, joints);
  }

  /* ---- the fitting ---- */

  function dispose(root) {
    var rec = records.get(root);
    if (!rec) return;
    if (rec.group) {
      if (rec.group.parent) rec.group.parent.remove(rec.group);
      rec.group.traverse(function (o) { if (o.isMesh && o.geometry) o.geometry.dispose(); });
    }
    if (rec.level >= 3 && RC.models.rollCage) RC.models.rollCage.dispose(root);
    records.delete(root);
  }

  function apply(root, want) {
    if (!root) return null;
    var seen = records.get(root);
    if (seen && seen.level === want) return seen;
    dispose(root);
    if (!want) return null;
    var rec = { level: want, group: null, cage: null };
    if (want >= 3) {
      /* the hoop and the cage are roll-cage.js's own measured fitting */
      if (RC.models.rollCage) {
        rec.cage = RC.models.rollCage.fit(root, { full: want >= 4 }) || null;
      }
    } else if (want > 0) {
      var skin = skinOf(root), wheels = wheelsOf(root);
      if (skin && wheels.length >= 2) {
        rec.group = want === 1 ?
          strutBrace(root, skin, obstaclesOf(root), wheels) :
          bodyBraces(root, skin, wheels);
      }
    }
    rec.built = !!(rec.group || rec.cage);
    records.set(root, rec);
    return rec;
  }

  /* the workshop previews a candidate through the same door: while it
   * shows one, the road must not put the fitted level back over it */
  function previewing(root) {
    var st = RC.workshop && RC.workshop.state ? RC.workshop.state() : null;
    if (!st || !st.open || st.slot !== 'cage' || !st.proposed || !st.proposed.cage) return false;
    return !st.mesh || st.mesh === root;
  }

  /* per frame from js/car.js: the car carries what his tune fits */
  function sync(root, tuneId) {
    if (!root || !RC.tuningParts) return;
    var want = 0;
    if (tuneId) {
      var id = RC.tuningParts.fitted(tuneId).cage;
      var p = id && RC.tuningParts.part(id);
      if (p) want = p.level;
    }
    if (previewing(root)) return;
    if (level(root) !== want) apply(root, want);
  }

  return { apply: apply, of: of, level: level, sync: sync,
    protection: protection, dispose: dispose };
})();
