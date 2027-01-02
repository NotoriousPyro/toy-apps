/* Real Car — js/models/roll-cage.js: roll bars and welded cages shaped round
 * the car's own shell, not round a guessed box.
 *
 * A cage is measured from the actual vehicle: the shell's own vertices give
 * the roof line and the cabin sides at every station a bar needs, and the
 * sill top off the door frame is the ledge the foot plates stand on; the
 * windscreen post comes from the model's own screen data; the
 * door bars mount inside the door frame and on the sill, never off a door
 * card (a card can sit wrong and still be no measure of the cabin); the
 * seats come from the cabin's own occupant anchors, so no bar passes through
 * a head. A rear hoop is the cheap fitting; the complete cage adds the front
 * bars along the posts, the roof rails, the header bar, the rear braces and
 * the door bars. Foot plates, joint sleeves and padding go on wherever the
 * bars meet the car or each other, and never in front of a face.
 *
 * Nothing here fits itself: stock cars never grow a cage. The workshop's
 * cage purchase calls fit() for a bought upgrade, view() to swap a car not
 * being looked at to its one-draw distance view, and dispose() when the
 * fitting comes off. Records follow the fitted-cabin pattern.
 *
 * RC.models.rollCage = {
 *   eligible(root)        can this car take a cage (asks nothing, fits nothing)
 *   fit(root, options)    build the cage; options.full for the complete cage
 *   of(root)              the fitting record, or null
 *   view(root, far)       true: the cheap distance view; false: the full one
 *   dispose(root)         take the cage off and give the car back
 * }
 * The record carries the measured bounds and every bar's centre line in the
 * car root's frame, so the purchase can price and check a fitting without
 * measuring again.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.rollCage = (function () {
  'use strict';

  var V = THREE.Vector3;
  var records = new WeakMap();
  var farCache = {};               /* cheap view geometry, shared per layout */

  var BAR_R = 0.019;               /* 38 mm tube, as a cage is welded */
  var GAP_ROOF = 0.035;            /* bar surface to the headlining */
  var GAP_SIDE = 0.045;            /* bar centre inboard of the shell side */
  var GAP_DOOR = 0.07;             /* further in: a door skin swings here */
  var PLATE_W = 0.13, PLATE_H = 0.016;
  var SEAT_BACK = 0.52;            /* cushion centre to the seat back's face */
  var FAMILIES = { sedan: 1, hatch: 1, coupe: 1, estate: 1, cruiser: 1 };
  var OPENING = /door|hood|bonnet|trunk|boot|bumper/i;

  function starter(root) {
    return root.name === 'player_sedan' || root.name === 'player-car';
  }

  function eligible(root) {
    if (!root) return false;
    if (records.get(root)) return true;
    var M = RC.models;
    if (starter(root)) {
      return !!(RC.fittedCabin && M && M.sedan && M.sedan.windscreenPost && M.cabinOccupants);
    }
    if (!M || !M.fleetCabins || !M.fleetCabins.family || !M.cabinOccupants) return false;
    var kind = M.fleetCabins.family(root);
    if (!FAMILIES[kind]) return false;
    var body = root.getObjectByName('body'), model = body && body.parent;
    var screen = (model && model.userData.screen) || root.userData.screen;
    return !!(screen && screen.post && screen.post.length === 2);
  }

  function of(root) { return (root && records.get(root)) || null; }

  /* ---- measuring: every number below is read off the car itself ---- */

  function measure(root, occ) {
    var M = RC.models, model = occ.model, own = starter(root);
    root.updateWorldMatrix(true, true);
    var rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    /* model frame -> root frame, through whatever packs the model */
    function toRoot(frame, p) {
      return p.clone().applyMatrix4(frame.matrixWorld).applyMatrix4(rootInv);
    }
    /* a door's box as it stands shut, in the root's frame: a box taken in the
     * world swells with the way the car is parked, and an open door swings */
    function shut(door) {
      var swung = door.rotation.y;
      door.rotation.y = 0;
      door.updateWorldMatrix(true, true);
      var box = new THREE.Box3();
      door.traverse(function (o) {
        if (!o.isMesh) return;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        box.union(o.geometry.boundingBox.clone().applyMatrix4(
          new THREE.Matrix4().multiplyMatrices(rootInv, o.matrixWorld)));
      });
      door.rotation.y = swung;
      door.updateWorldMatrix(true, true);
      return box;
    }
    /* the fixed shell's own vertices, in the root's frame; opening panels
     * (doors, bonnet, boot, bumpers) are not structure to weld to */
    var vx = [], vy = [], vz = [];
    root.traverse(function (o) {
      if (!o.isMesh || !/^(body|body-paint)$/.test(o.name || '')) return;
      for (var a = o.parent; a && a !== root; a = a.parent) {
        if (OPENING.test(a.name || '')) return;
      }
      var at = o.geometry.attributes.position;
      if (!at) return;
      var v = new V();
      for (var i = 0; i < at.count; i++) {
        v.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld).applyMatrix4(rootInv);
        vx.push(v.x); vy.push(v.y); vz.push(v.z);
      }
    });
    if (vx.length < 100) return null;
    /* windowed queries over the shell; the window widens when a station
     * falls in an opening (a door aperture has no shell in it) */
    function each(z, dz, y0, y1, x0, x1, fn) {
      for (var round = 1; round <= 5; round++) {
        var w = dz * round, found = false;
        for (var i = 0; i < vx.length; i++) {
          if (Math.abs(vz[i] - z) > w) continue;
          if (vy[i] < y0 || vy[i] > y1) continue;
          if (vx[i] < x0 || vx[i] > x1) continue;
          found = true; fn(i);
        }
        if (found) return true;
      }
      return false;
    }
    function roofY(z) {
      var best = null;
      each(z, 0.18, -Infinity, Infinity, -Infinity, Infinity, function (i) {
        if (best === null || vy[i] > best) best = vy[i];
      });
      return best;
    }
    function roofAt(x, z) {
      var best = null;
      each(z, 0.18, -Infinity, Infinity, x - 0.15, x + 0.15, function (i) {
        if (best === null || vy[i] > best) best = vy[i];
      });
      return best;
    }
    /* the mounting line: the sill top, measured off the door frame. The
     * shell mesh carries no cabin floor pan (the interior carpet draws
     * it), so the sill is the real ledge a foot plate stands on. */
    function floorY(z) {
      return aperture ? aperture.sill : null;
    }
    function maxAbsX(z, dz, y0, y1, side) {
      var best = null;
      each(z, dz, y0, y1, side < 0 ? -Infinity : 0.02, side < 0 ? -0.02 : Infinity, function (i) {
        var a = Math.abs(vx[i]);
        if (best === null || a > best) best = a;
      });
      return best;
    }
    function sideX(z, y0, y1) {
      var best = null;
      each(z, 0.18, y0, y1, -Infinity, Infinity, function (i) {
        var a = Math.abs(vx[i]);
        if (best === null || a > best) best = a;
      });
      return best;
    }
    /* the belt line, the windscreen post and the door frame, each from the
     * model's own data and carried into the root's frame */
    var beltY = null, post = null, aperture = null, body = null, mdl = null;
    if (own) {
      var glass = M.sedan.glassLine, wp = M.sedan.windscreenPost;
      if (!glass || !wp || !wp.ends || wp.ends.length < 2) return null;
      beltY = toRoot(model, new V(0, glass.belt, 0)).y;
      post = { radius: wp.radius || 0.032,
        foot: toRoot(model, new V(wp.ends[0][0], wp.ends[0][1], wp.ends[0][2])),
        head: toRoot(model, new V(wp.ends[1][0], wp.ends[1][1], wp.ends[1][2])) };
      var door = model.getObjectByName('doorLeft') || root.getObjectByName('doorLeft');
      if (!door) return null;
      var box = shut(door);
      aperture = { front: box.min.z + 0.03, back: box.max.z - 0.03,
        sill: box.min.y + 0.04, header: box.max.y - 0.06 };
    } else {
      body = root.getObjectByName('body'); mdl = body && body.parent;
      var screen = (mdl && mdl.userData.screen) || root.userData.screen;
      if (!screen || !screen.post || screen.post.length < 2) return null;
      var frame = mdl || root;
      post = { radius: screen.pillarRadius || 0.03,
        foot: toRoot(frame, new V(screen.post[0][0], screen.post[0][1], screen.post[0][2])),
        head: toRoot(frame, new V(screen.post[1][0], screen.post[1][1], screen.post[1][2])) };
      /* the door frame: the variant's own panel cuts when it has them,
       * otherwise the aperture the hung door fills; the belt line is the
       * panel's, or the post foot the glass stands on */
      var panels = root.userData.panels || (mdl && mdl.userData.panels);
      beltY = panels ? toRoot(frame, new V(0, panels.belt, 0)).y : post.foot.y;
      var door = frame.getObjectByName('doorLeft');
      var box = door ? shut(door) : null;
      if (!panels && !box) return null;
      aperture = { front: panels ? toRoot(frame, new V(0, 0, panels.front)).z : box.min.z + 0.03,
        back: panels ? toRoot(frame, new V(0, 0, panels.back)).z : box.max.z - 0.03,
        sill: box ? box.min.y + 0.04 : beltY - 0.5,
        header: box ? box.max.y - 0.04 : beltY + 0.35 };
      if (panels) {
        aperture.header = Math.min(aperture.header, toRoot(frame, new V(0, panels.header, 0)).y);
      }
    }
    if (!(post.head.y > post.foot.y) || !(aperture.back > aperture.front)) return null;
    /* where everybody sits, from the cabin's own anchors */
    var eyes = [], cushions = [];
    for (var s = 0; s < 4; s++) {
      var e = M.cabinOccupants.eye(root, s);
      eyes.push(e ? new V(e.x, e.y, e.z) : null);
      var place = M.cabinOccupants.place(root, s);
      cushions.push(place && place.point ? toRoot(place.frame, place.point) : null);
    }
    if (!cushions[0]) return null;
    /* the interior mirror: no bar may black it out */
    var mirror = null;
    var fitted = occ.fitted;
    var fgroup = fitted && (fitted.group || (fitted.fitted && fitted.fitted.group));
    if (fgroup) {
      var mo = fgroup.getObjectByName('cockpit-mirror') || fgroup.getObjectByName('cockpit-mirror-stalk');
      if (mo) {
        var mp = new V().setFromMatrixPosition(mo.matrixWorld).applyMatrix4(rootInv);
        mirror = /stalk/.test(mo.name || '') ?
          { x: mp.x, y: mp.y - 0.07, z: mp.z + 0.03 } : { x: mp.x, y: mp.y, z: mp.z };
      }
    }
    return { model: model, beltY: beltY, post: post, aperture: aperture,
      eyes: eyes, cushions: cushions, mirror: mirror,
      roofY: roofY, roofAt: roofAt, floorY: floorY, maxAbsX: maxAbsX, sideX: sideX };
  }

  /* ---- the layout: where every bar runs, in the root's frame ---- */

  function plan(m, full) {
    var bars = [], plates = [], joints = [], pads = [];
    function bar(part, a, b) { bars.push({ part: part, a: a, b: b, r: BAR_R }); }
    var beltY = m.beltY, ap = m.aperture, post = m.post;
    var frontZ = null, rearZ = null, rearEyeZ = null;
    [0, 1].forEach(function (s) {
      var c = m.cushions[s];
      if (c && (frontZ === null || c.z > frontZ)) frontZ = c.z;
    });
    [2, 3].forEach(function (s) {
      var c = m.cushions[s], e = m.eyes[s];
      if (c && (rearZ === null || c.z < rearZ)) rearZ = c.z;
      if (e && (rearEyeZ === null || e.z < rearEyeZ)) rearEyeZ = e.z;
    });
    if (frontZ === null) return null;
    /* how far back the cabin still stands tall enough to hoop: the last
     * station whose roof clears the belt by a head */
    var cabinRearZ = frontZ;
    for (var step = 0; step < 40; step++) {
      var h = m.roofY(cabinRearZ + 0.1);
      if (h === null || h < beltY + 0.25) break;
      cabinRearZ += 0.1;
    }
    /* the hoop stands behind the front seat backs when the rear row leaves
     * room ahead of their faces; otherwise behind the rear row, but never
     * out on the boot deck */
    var frontBackZ = frontZ + SEAT_BACK, hoopZ;
    if (rearZ !== null && rearEyeZ !== null) {
      var room = rearEyeZ - 0.12 - frontBackZ;
      if (room >= 0.10) {
        hoopZ = frontBackZ + room / 2;
      } else {
        hoopZ = Math.min(rearZ + 0.62, cabinRearZ - 0.15);
      }
    } else {
      hoopZ = Math.min(frontBackZ + 0.10, cabinRearZ - 0.15);
    }
    if (hoopZ < frontBackZ + 0.08) return null;
    var floorH = m.floorY(hoopZ), roofH = m.roofY(hoopZ);
    if (floorH === null || roofH === null) return null;
    /* the legs follow the shell: plumb to the belt, then in along the
     * tumblehome to the roof rail */
    var legX = {}, railTop = Infinity, topY = Infinity;
    [-1, 1].forEach(function (side) {
      var lx = m.maxAbsX(hoopZ, 0.18, floorH - 0.02, floorH + 0.08, side) ||
        m.maxAbsX(hoopZ, 0.18, floorH - 0.06, floorH + 0.2, side) ||
        m.maxAbsX(hoopZ, 0.18, floorH - 0.06, beltY, side);
      var rx = m.maxAbsX(hoopZ, 0.18, roofH - 0.22, roofH + 0.05, side);
      if (lx === null || rx === null) return;
      legX[side] = lx - GAP_SIDE - BAR_R;
      railTop = Math.min(railTop, rx - GAP_SIDE - BAR_R);
    });
    if (!legX[-1] || !legX[1] || railTop === Infinity) return null;
    [-railTop, 0, railTop].forEach(function (x) {
      var h = m.roofAt(x, hoopZ);
      if (h !== null) topY = Math.min(topY, h);
    });
    if (topY === Infinity) topY = roofH;
    topY -= GAP_ROOF + BAR_R;
    if (!(topY > beltY + 0.1)) return null;
    var mir = m.mirror;
    var kneeY = Math.min(beltY, topY - 0.05);
    [-1, 1].forEach(function (side) {
      var s = side, lx = legX[side];
      bar('cage-hoop', new V(s * lx, floorH + PLATE_H, hoopZ), new V(s * lx, kneeY, hoopZ));
      bar('cage-hoop', new V(s * lx, kneeY, hoopZ), new V(s * railTop, topY, hoopZ));
      plates.push({ x: s * lx, y: floorH, z: hoopZ });
      joints.push(new V(s * lx, kneeY, hoopZ), new V(s * railTop, topY, hoopZ));
    });
    bar('cage-hoop', new V(-railTop, topY, hoopZ), new V(railTop, topY, hoopZ));
    bar('cage-hoop', new V(-railTop, topY, hoopZ),
      new V(legX[1], floorH + PLATE_H + 0.12, hoopZ));
    joints.push(new V(legX[1], floorH + PLATE_H + 0.12, hoopZ));
    /* padding beside each head, never across the mirror's line */
    [-1, 1].forEach(function (side) {
      var inner = Math.min(railTop * 0.35, 0.22), outer = railTop * 0.9;
      if (outer - inner < 0.08) return;
      pads.push({ a: new V(side * inner, topY, hoopZ), b: new V(side * outer, topY, hoopZ), r: BAR_R * 2.4 });
    });

    if (full) {
      /* front bars: off the sill at the door frame's front, then hidden
       * inside the windscreen post's own silhouette up to the roof */
      var inHead = {};
      [-1, 1].forEach(function (side) {
        var s = side;
        var foot = new V(s * post.foot.x, post.foot.y, post.foot.z);
        var head = new V(s * post.head.x, post.head.y, post.head.z);
        var frameX = m.maxAbsX(ap.front - 0.15, 0.2, ap.sill - 0.02, ap.sill + 0.08, side) ||
          m.maxAbsX(ap.front - 0.15, 0.2, ap.sill - 0.06, ap.sill + 0.2, side) ||
          m.maxAbsX(ap.front, 0.3, ap.sill, beltY, side);
        if (frameX === null) return;
        var sillX = frameX - GAP_DOOR - BAR_R;
        var bottom = new V(s * sillX, ap.sill + PLATE_H, ap.front + 0.06);
        var t = Math.max(0, Math.min(1, (beltY - foot.y) / (head.y - foot.y)));
        var atBelt = new V(foot.x + (head.x - foot.x) * t, beltY, foot.z + (head.z - foot.z) * t);
        var inBelt = new V(atBelt.x - s * post.radius, atBelt.y, atBelt.z);
        var top = new V(head.x - s * post.radius, head.y, head.z);
        bar('cage-front', bottom, inBelt);
        bar('cage-front', inBelt, top);
        inHead[side] = top;
        plates.push({ x: s * sillX, y: ap.sill, z: ap.front + 0.06 });
        joints.push(inBelt, inBelt.clone().lerp(top, 0.88));
      });
      if (!inHead[-1] || !inHead[1]) return null;
      /* roof rails: post head back to the hoop's top corner, following the
       * roof edge down as it falls away */
      [-1, 1].forEach(function (side) {
        var s = side, prev = inHead[side];
        for (var k = 1; k <= 3; k++) {
          var z = post.head.z + (hoopZ - post.head.z) * k / 3, pt;
          if (k === 3) {
            pt = new V(s * railTop, topY, hoopZ);
          } else {
            var h = m.roofY(z);
            var rx = h === null ? null : m.maxAbsX(z, 0.18, h - 0.22, h + 0.05, side);
            if (rx === null) return;
            var x = s * (rx - GAP_SIDE - BAR_R);
            var ry = m.roofAt(x, z);
            pt = new V(x, (ry === null ? h : ry) - GAP_ROOF - BAR_R, z);
          }
          bar('cage-roof', prev, pt);
          prev = pt;
        }
        joints.push(prev);
      });
      /* the header bar, above the glass top and under the roof's leading
       * edge, span between the front bars */
      var hz = post.head.z - 0.03, crown = m.roofY(hz);
      if (crown !== null) {
        var hy = post.head.y + BAR_R + 0.005;
        if (hy + BAR_R > crown - 0.005) hy = crown - 0.005 - BAR_R;
        if (hy > post.head.y - 0.05) {
          var hx = Math.abs(inHead[1].x);
          /* where the mirror hangs in the bar's line, the bar parts around it */
          var gap = null;
          if (mir && mir.z < hz && hz - mir.z < 0.6 && Math.abs(mir.y - hy) < 0.30 && Math.abs(mir.x) < hx) {
            gap = mir.x;
          }
          var spans = gap === null ? [[-hx, hx]] : [[-hx, gap - 0.17], [gap + 0.17, hx]];
          spans.forEach(function (sp) {
            if (sp[1] - sp[0] < 0.10) return;
            bar('cage-roof', new V(sp[0], hy, hz), new V(sp[1], hy, hz));
            joints.push(new V(sp[0], hy, hz), new V(sp[1], hy, hz));
          });
        }
      }
      /* door bars: inside the door frame, inboard of the swinging skin,
       * from the sill up across the aperture */
      [-1, 1].forEach(function (side) {
        var s = side;
        var fX = m.maxAbsX(ap.front - 0.15, 0.2, ap.sill, beltY, side);
        var bX = m.maxAbsX(ap.back + 0.15, 0.2, ap.sill, beltY, side);
        if (fX === null || bX === null) return;
        var dx = Math.min(fX, bX) - GAP_DOOR - BAR_R;
        var lo = new V(s * dx, ap.sill + PLATE_H + BAR_R, ap.front + 0.08);
        /* up to the belt line: higher and it bars the side window */
        var hi = new V(s * dx, Math.min(beltY, ap.header - 0.06), ap.back - 0.08);
        bar('cage-doors', lo, hi);
        bar('cage-doors', lo, new V(s * dx, lo.y, ap.back - 0.08));
        joints.push(lo, hi);
        pads.push({ a: lo.clone().lerp(hi, 0.55), b: lo.clone().lerp(hi, 0.95), r: BAR_R * 2.4 });
      });
      /* rear braces: off the hoop's top corners back to the package shelf
       * under the rear window (the sill line behind the hoop runs over the
       * wheel arch, where there is no metal to weld to) */
      var braceZ = Math.min(hoopZ + 0.35, cabinRearZ - 0.05), shelfY = beltY - 0.04;
      if (braceZ > hoopZ + 0.1) {
        [-1, 1].forEach(function (side) {
          var s = side;
          var bx = m.maxAbsX(braceZ, 0.15, shelfY - 0.1, shelfY + 0.1, side);
          if (bx === null) return;
          bx -= GAP_SIDE + BAR_R + 0.02;
          bar('cage-braces', new V(s * railTop, topY, hoopZ), new V(s * bx, shelfY, braceZ));
          plates.push({ x: s * bx, y: shelfY - PLATE_H, z: braceZ });
        });
      }
    }
    /* no padding hangs in front of a face: it would blind the occupant.
     * Beside a head (outside the forward cone) it stays. */
    function segDist(p, a, b) {
      var ab = new V().subVectors(b, a), ap = new V().subVectors(p, a);
      var t = Math.max(0, Math.min(1, ap.dot(ab) / Math.max(ab.lengthSq(), 1e-9)));
      var at = a.clone().addScaledVector(ab, t);
      return { d: p.distanceTo(at), z: at.z, x: at.x };
    }
    function faceFree(pads) {
      return pads.filter(function (pad) {
        for (var i = 0; i < m.eyes.length; i++) {
          var e = m.eyes[i];
          if (!e) continue;
          var r = segDist(e, pad.a, pad.b);
          if (r.d < 0.5 && r.z < e.z - 0.05 && Math.abs(r.x - e.x) < 0.35) return false;
        }
        return true;
      });
    }
    pads = faceFree(pads);
    if (!pads.length) {
      /* every sleeve would hang in a face: pad the legs at shoulder height */
      var near = m.eyes.some(function (e) {
        return e && Math.abs(e.z - hoopZ) <= 0.6 && Math.abs(e.x) < Math.abs(legX[1]) - 0.15;
      });
      if (near && topY - kneeY > 0.1) {
        [-1, 1].forEach(function (side) {
          var s = side, lx = legX[side];
          var y = kneeY + Math.min(0.15, (topY - kneeY) / 2);
          var t = (y - kneeY) / (topY - kneeY);
          var at = new V(s * (lx + (railTop - lx) * t), y, hoopZ);
          var dir = new V(s * (railTop - lx), topY - kneeY, 0).normalize();
          pads.push({ a: at.clone().addScaledVector(dir, -0.15),
            b: at.clone().addScaledVector(dir, 0.15), r: BAR_R * 2.4 });
        });
      }
      pads = faceFree(pads);
    }
    return { bars: bars, plates: plates, joints: joints, pads: pads,
      hoopZ: hoopZ, topY: topY };
  }

  /* ---- building ---- */

  function tube(a, b, r, material, seg) {
    var along = new V().subVectors(b, a), len = along.length();
    if (len < 1e-6) return null;
    var mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg || 10, 1), material);
    mesh.position.copy(a).addScaledVector(along, 0.5);
    mesh.quaternion.setFromUnitVectors(new V(0, 1, 0), along.normalize());
    return mesh;
  }

  /* weld a part's loose meshes into one draw per material, and give the
   * sources back */
  function weldPart(g) {
    var old = [];
    g.traverse(function (o) { if (o.isMesh) old.push(o.geometry); });
    RC.models.cockpit.weld(g);
    old.forEach(function (geo) { if (geo) geo.dispose(); });
  }

  function fit(root, options) {
    if (!root) return null;
    var seen = records.get(root);
    if (seen) return seen;
    if (!eligible(root)) return null;
    var M = RC.models;
    var occ = M.cabinOccupants.fit(root);
    if (!occ || !occ.model) return null;
    var m = measure(root, occ);
    if (!m) return null;
    var full = !!(options && options.full);
    var layout = plan(m, full);
    if (!layout || !layout.bars.length) return null;
    var model = m.model;
    root.updateWorldMatrix(true, true);
    /* root frame -> model frame: the cage hangs on the model, so it follows
     * the body's own tilt and shake */
    var toModel = new THREE.Matrix4().copy(model.matrixWorld).invert().multiply(root.matrixWorld);
    function tm(p) { return p.clone().applyMatrix4(toModel); }
    var mats = RC.cabinMaterials();
    var steel = mats.plastic, foam = mats.rubber;
    var group = new THREE.Group();
    group.name = 'roll-cage';
    var parts = {};
    function part(name) {
      var g = parts[name];
      if (!g) { g = parts[name] = new THREE.Group(); g.name = name; group.add(g); }
      return g;
    }
    layout.bars.forEach(function (b) {
      var mesh = tube(tm(b.a), tm(b.b), b.r, steel, 10);
      if (mesh) part(b.part).add(mesh);
    });
    layout.plates.forEach(function (p) {
      var at = tm(new V(p.x, p.y + PLATE_H / 2, p.z));
      part('cage-feet').add(RC.models.cockpit.rounded(PLATE_W, PLATE_H, PLATE_W, 0.004,
        steel, at.x, at.y, at.z));
    });
    layout.joints.forEach(function (p) {
      var at = tm(p);
      var mesh = new THREE.Mesh(new THREE.SphereGeometry(BAR_R * 1.4, 8, 6), steel);
      mesh.position.copy(at);
      part('cage-joints').add(mesh);
    });
    layout.pads.forEach(function (p) {
      var mesh = tube(tm(p.a), tm(p.b), p.r, foam, 8);
      if (mesh) part('cage-padding').add(mesh);
    });
    model.add(group);
    root.updateWorldMatrix(true, true);
    Object.keys(parts).forEach(function (name) { weldPart(parts[name]); });
    /* nothing here stops a bullet or takes a dent: the skin round it does.
     * workshopHardware keeps the workshop's cutaway from turning the cage
     * itself to glass — it is what the cutaway exists to show */
    group.traverse(function (o) {
      if (!o.isMesh) return;
      o.raycast = function () {};
      o.userData.noDent = true;
      o.userData.workshopHardware = true;
    });
    /* the cheap distance view: every bar in one draw, shared by cars whose
     * measured layout is the same */
    var farGroup = new THREE.Group();
    farGroup.name = 'roll-cage-far';
    var key = (full ? 'full' : 'hoop');
    layout.bars.forEach(function (b) {
      /* as the geometry is built: in the model's frame */
      var a = tm(b.a), z = tm(b.b);
      key += '|' + [a.x, a.y, a.z, z.x, z.y, z.z].map(function (n) {
        return n.toFixed(2);
      }).join(',');
    });
    var geo = farCache[key];
    if (!geo) {
      var temp = new THREE.Group();
      layout.bars.forEach(function (b) {
        var mesh = tube(tm(b.a), tm(b.b), b.r, steel, 5);
        if (mesh) temp.add(mesh);
      });
      temp.updateMatrixWorld(true);
      var old = [];
      temp.traverse(function (o) { if (o.isMesh) old.push(o.geometry); });
      RC.models.cockpit.weld(temp);
      old.forEach(function (g) { if (g) g.dispose(); });
      geo = temp.children.length ? temp.children[0].geometry : null;
      if (geo) farCache[key] = geo;
    }
    if (geo) {
      var farMesh = new THREE.Mesh(geo, steel);
      farMesh.raycast = function () {};
      farMesh.userData.noDent = true;
      farMesh.userData.workshopHardware = true;
      farGroup.add(farMesh);
    }
    farGroup.visible = false;
    model.add(farGroup);
    var rec = { root: root, model: model, full: full, group: group, farGroup: farGroup,
      bars: layout.bars, pads: layout.pads,
      bounds: { hoopZ: layout.hoopZ, topY: layout.topY, beltY: m.beltY,
        aperture: m.aperture, post: m.post, eyes: m.eyes, cushions: m.cushions,
        roofY: m.roofY, floorY: m.floorY, sideX: m.sideX } };
    records.set(root, rec);
    return rec;
  }

  function view(root, far) {
    var rec = records.get(root);
    if (!rec) return null;
    rec.group.visible = !far;
    rec.farGroup.visible = !!far;
    return rec;
  }

  function dispose(root) {
    var rec = records.get(root);
    if (!rec) return;
    if (rec.group.parent) rec.group.parent.remove(rec.group);
    rec.group.traverse(function (o) {
      if (o.isMesh && o.geometry) o.geometry.dispose();
    });
    /* the far view's geometry is shared between cars and stays cached */
    if (rec.farGroup.parent) rec.farGroup.parent.remove(rec.farGroup);
    records.delete(root);
  }

  return { eligible: eligible, fit: fit, of: of, view: view, dispose: dispose };
})();
