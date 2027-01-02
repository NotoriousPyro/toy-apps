/* Real Car — js/models/neighbourhood-houses.js: the residential streets wear
different houses. city-lots.js cuts the parcels and chooses a first
 * template for each; this module walks the real parcels street by street and
 * varies what stands on them, so no two neighbours wear the same template and
 * the row reads as terraces, detached houses and small flats rather than one
 * house repeated.
 *
 * RC.models.neighbourhoodHouses = { assign(), dress(obj, placement) }
 *
 * assign() runs at load, after js/world/city-lots.js and js/world/outer-suburb.js
 * have built their parcels and placements and before the world is built. It
 * works on the outer and centre infill and standing houses alike, never on
 * the run-down suburb (js/world/outer-suburb.js owns that placement and marks
 * its houses `worn`) and never on shops or POI buildings. Every choice is a
 * hash of the parcel id, so saves and LAN machines agree. Variant swaps stay
 * inside the footprint class the plot was cut for (the same string hash
 * buildings.js and city-lots.js use), so no plot rectangle is invalidated.
 *
 * dress(obj, placement) is called from js/world/placement.js once the house
 * stands in the world, the way outer-suburb.js wears its own. It adds the
 * form's parts as ordinary meshes of the house - bays, awnings, an attached
 * garage, flat entrance furniture, terrace party walls and eaves - so building-damage
 * takes them down with the wall they sit on. Doors stay clear, panes reuse
 * the house's own window glass, and userData.size is left alone: everything
 * beyond the footprint is listed in userData.overhang.
 *
 * Loads after js/world/outer-suburb.js, before js/world/placement.js.
 * Needs js/vendor/three.min.js and js/models/buildings.js (its kit). */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.neighbourhoodHouses = (function () {
  'use strict';

  var kit = null;
  function K() { return kit || (kit = RC.models.buildings.kit); }

  /* the string hash buildings.js and city-lots.js both use for house sizes */
  function hashOf(v) {
    var s = String(v === undefined ? 0 : v), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h;
  }

  /* variants that keep a house's footprint but wear a different style */
  var classes = null;
  function swapsFor(v) {
    if (!classes) {
      classes = {};
      for (var i = 0; i < 60; i++) {
        var h = hashOf(i);
        var key = (10 + (h % 3) * 2) + 'x' + (8 + ((h >> 3) % 3) * 2);
        (classes[key] = classes[key] || []).push(i);
      }
    }
    var h = hashOf(v);
    var key = (10 + (h % 3) * 2) + 'x' + (8 + ((h >> 3) % 3) * 2);
    var style = ((typeof v === 'number' ? v : hashOf(v)) >>> 0) % 12;
    return (classes[key] || []).filter(function (o) { return o % 12 !== style; });
  }

  /* ---------- which form each parcel wears ---------- */

  function rowKey(lot) {
    var f = lot.frontage;
    var alongX = Math.abs(f.x1 - f.x0) >= Math.abs(f.z1 - f.z0);
    var line = alongX ? Math.round((f.z0 + f.z1) / 2) : Math.round((f.x0 + f.x1) / 2);
    return (alongX ? 'x' : 'z') + line + '|' + ((lot.rotationY || 0) > 0 ? '+' : '-');
  }

  function assign() {
    var lots = RC.cityLots, data = RC.data;
    if (!lots || !lots.parcels || !data || !data.placements) return;
    var byId = {};
    data.placements.forEach(function (p) { byId[p.x + ',' + p.z] = p; });
    var rows = {};
    lots.parcels.forEach(function (lot) {
      if (lot.model !== 'buildings.house' && lot.model !== 'buildings.home') return;
      if (lot.district === 'rundown') return;        /* rundown keeps its own look */
      var p = byId[lot.id];
      if (!p || p.worn !== undefined || p.poi) return; /* the suburb's own, and POIs */
      var f = lot.frontage;
      var alongX = Math.abs(f.x1 - f.x0) >= Math.abs(f.z1 - f.z0);
      var key = rowKey(lot);
      (rows[key] = rows[key] || []).push({ lot: lot, p: p, alongX: alongX,
        at: alongX ? lot.x : lot.z });
    });
    Object.keys(rows).forEach(function (key) {
      var row = rows[key].sort(function (a, b) { return a.at - b.at; });
      var prev = null, prev2 = null;
      row.forEach(function (e) {
        vary(e, prev, prev2);
        prev2 = prev; prev = e;
      });
    });
  }

  function vary(e, prev, prev2) {
    var p = e.p, lot = e.lot, h = hashOf(lot.id);
    var dress = { bay: false, awning: false, garage: false, flats: false, terrace: false };
    if (p.model === 'buildings.house') {
      /* same footprint, another template, when the neighbour wears this one */
      if (prev && prev.p.model === 'buildings.house' && prev.p.variant === p.variant) {
        var alts = swapsFor(p.variant).filter(function (v) {
          return (!prev || v !== prev.p.variant) && (!prev2 || v !== prev2.p.variant);
        });
        if (alts.length) { p.variant = alts[h % alts.length]; p.swapped = true; }
      }
      var outer = lot.district === 'outer';
      if (outer && h % 9 === 0) { dress.flats = true; p.height = 9; }
      else if (outer && h % 7 === 0) dress.terrace = true;
      if (outer && lot.drive && h % 3 === 0) dress.garage = true;
      if (h % 2 === 0) dress.bay = true;
      if (h % 4 === 1) dress.awning = true;
    } else {
      /* family homes: the kind sets the footprint, so only the paint moves */
      if (prev && prev.p.model === 'buildings.home' && prev.p.variant === p.variant &&
          prev.p.paint === p.paint) {
        p.paint = (p.paint + 1 + (h % 2)) % 3;
      }
      if (h % 3 === 0) dress.bay = true;
      if (h % 5 === 0) dress.awning = true;
    }
    p.dress = dress;
    p.lot = lot;
  }

  /* ---------- the parts themselves ---------- */

  function glassOf(obj) {
    var found = null;
    obj.traverse(function (o) {
      if (!found && o.isMesh && o.name === 'window-glass') found = o.material;
    });
    return found;
  }

  function stripeMaterial(h) {
    var K2 = K();
    var a = ['#b4443c', '#3f6b4f', '#3d5a80', '#8a6d3b'][h % 4];
    var cv = K2.makeCanvas(64, 64, function (g) {
      g.fillStyle = '#f2ead8'; g.fillRect(0, 0, 64, 64);
      g.fillStyle = a;
      for (var i = 0; i < 64; i += 16) g.fillRect(i, 0, 8, 64);
    });
    if (!cv) return K2.mat(a, 0.9);
    var t = K2.texFrom(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return new THREE.MeshLambertMaterial({ map: t });
  }

  /* a glazed bay on the front wall, beside the door and clear of the path */
  function addBay(obj, p, h) {
    var K2 = K(), size = obj.userData.size;
    var W = size.x, D = size.z;
    var doorX = (obj.userData.plan && obj.userData.plan.front) ? obj.userData.plan.front.x : 0;
    var side = (h >>> 3) % 2 ? 1 : -1;
    var bw = 1.7, out = 0.55, sill = 0.85, bh = 1.45;
    var cx = doorX + side * (1.35 + bw / 2);
    if (Math.abs(cx) + bw / 2 > W / 2 - 0.25) cx = doorX - side * (1.35 + bw / 2);
    if (Math.abs(cx) + bw / 2 > W / 2 - 0.25) return;   /* no room on this front */
    var front = D / 2, wall = K2.mat(obj.userData.wallColour || '#c8bca1', 0.85);
    var trim = K2.mat(obj.userData.trimColour || '#f5ebd3', 0.72);
    var roof = K2.mat(obj.userData.roofColour || '#4b5054', 0.88);
    var g = new THREE.Group();
    g.add(K2.box(bw, bh, out, wall, cx, sill, front + out / 2 - 0.02));
    /* the glazing: the house's window glass is only a shine, so each pane
       has a dark backing, and both stand just proud of the bay's walls */
    var glass = glassOf(obj), dark = K2.mat('#34495c', 0.25);
    var ph = bh - 0.3, foot = sill + 0.15;   /* K2.box takes the underside */
    function pane(w, d, x, z, sx, sz) {
      g.add(K2.box(w, ph, d, dark, x, foot, z));
      if (glass) g.add(K2.box(w, ph, d, glass, x + sx, foot, z + sz));
    }
    pane(bw - 0.24, 0.02, cx, front + out - 0.015, 0, 0.012);
    [-1, 1].forEach(function (s) {
      pane(0.02, out - 0.18, cx + s * (bw / 2), front + out / 2, s * 0.012, 0);
    });
    g.add(K2.box(0.06, ph, 0.05, trim, cx, foot, front + out));
    g.add(K2.box(bw - 0.18, 0.06, 0.05, trim, cx, foot + ph, front + out));
    g.add(K2.box(bw + 0.16, 0.09, out + 0.14, trim, cx, sill - 0.05, front + out / 2));
    var cap = K2.box(bw + 0.2, 0.1, out + 0.2, roof, cx, sill + bh, front + out / 2);
    cap.rotation.x = 0.12;
    g.add(cap);
    obj.add(merge(g));
    var o = obj.userData.overhang || (obj.userData.overhang = {});
    o.bay = out;
  }

  /* a striped awning over a front window, clear of the door */
  function addAwning(obj, p, h, overDoor) {
    var K2 = K(), size = obj.userData.size;
    var W = size.x, D = size.z;
    var doorX = (obj.userData.plan && obj.userData.plan.front) ? obj.userData.plan.front.x : 0;
    var front = D / 2;
    var wide = overDoor ? 2.3 : 1.9, out = overDoor ? 1.0 : 0.85;
    var cx = overDoor ? doorX : doorX + ((h >>> 5) % 2 ? 1 : -1) * (1.5 + wide / 2);
    if (Math.abs(cx) + wide / 2 > W / 2 - 0.2) cx = doorX - ((h >>> 5) % 2 ? 1 : -1) * (1.5 + wide / 2);
    if (Math.abs(cx) + wide / 2 > W / 2 - 0.2) return;
    var y = overDoor ? 2.75 : 2.5;
    var g = new THREE.Group();
    var slope = K2.box(wide, 0.06, out, stripeMaterial(h), cx, y, front + out / 2 - 0.03);
    slope.rotation.x = 0.3;
    g.add(slope);
    var trim = K2.mat(obj.userData.trimColour || '#f5ebd3', 0.72);
    g.add(K2.box(wide, 0.12, 0.06, trim, cx, y - out * 0.15, front + out - 0.02));
    [-1, 1].forEach(function (s) {
      g.add(K2.box(0.05, 0.05, out * 0.9, trim, cx + s * (wide / 2 - 0.06), y - out * 0.14, front + out / 2));
    });
    obj.add(merge(g));
    var o = obj.userData.overhang || (obj.userData.overhang = {});
    o.awning = Math.max(o.awning || 0, out);
  }

  /* an attached garage on the drive strip, behind the parked car */
  function addGarage(obj, p, h) {
    var K2 = K(), size = obj.userData.size, lot = p.lot;
    if (!lot || !lot.drive) return;
    var W = size.x, D = size.z;
    var x0 = W / 2 + 0.2, wide = Math.min(3.0, (lot.drive.x1 - lot.drive.x0) - 0.4);
    if (wide < 2.4) return;
    var z0 = -D / 2, deep = Math.min(5.0, D + 1.5), H = 2.55;
    var wall = obj.userData.wallColour || '#c8bca1';
    var roof = obj.userData.roofColour || '#4b5054';
    var trim = obj.userData.trimColour || '#f5ebd3';
    var g = new THREE.Group();
    var cx = x0 + wide / 2, cz = z0 + deep / 2;
    var spec = RC.models.outbuildings.spec('garage', cx, cz, 0, wide, deep, { door: '#d8d4c8', trim: trim });
    var plan = spec.plan;
    /* the house's side, which still stops him while the garage is looked after */
    spec.jambs = [{ x0: -wide / 2 - 0.6, x1: -wide / 2 - 0.2, z0: -deep / 2, z1: D / 2 - cz }];
    RC.models.outbuildings.walls(plan, wall, trim, roof).forEach(function (b) {
      g.add(K2.box(b[1], b[2], b[3], K2.mat(b[0], 0.85), cx + b[4], b[5], cz + b[6]));
    });
    /* the big doors stay shut, ribbed, with the window let into them; he
       goes in by the leaf beside them */
    var from = plan.front.x + 0.6, to = wide / 2 - 0.08, o = plan.window;
    var door = K2.mat('#d8d4c8', 0.6), dark = K2.mat('#8f8b81', 0.7), face = z0 + deep + 0.008;
    function panel(x0, x1, y0, y1, material, out) {
      if (x1 - x0 > 0.01) g.add(K2.box(x1 - x0, y1 - y0, 0.016, material, cx + (x0 + x1) / 2, y0, face + (out || 0)));
    }
    panel(from, to, 0.04, o.y0 - 0.05, door);
    panel(from, to, o.y1 + 0.05, 2.14, door);
    panel(from, o.x0 - 0.05, o.y0 - 0.05, o.y1 + 0.05, door);
    panel(o.x1 + 0.05, to, o.y0 - 0.05, o.y1 + 0.05, door);
    [0.3, 0.57, 0.84, 1.9].forEach(function (y) { panel(from + 0.05, to - 0.05, y, y + 0.025, dark, 0.012); });
    panel(from, to, 2.14, 2.19, dark, 0.012);
    [from, to - 0.04].forEach(function (x) { panel(x, x + 0.04, 0.04, 2.14, dark, 0.012); });
    panel((from + to) / 2 - 0.08, (from + to) / 2 + 0.08, 0.95, 0.99, dark, 0.03);
    obj.userData.outbuilding = spec;
    obj.add(merge(g));
    var o = obj.userData.overhang || (obj.userData.overhang = {});
    o.garage = wide;
  }

  /* the furniture that makes a tall house read as small flats */
  function addFlats(obj, p, h) {
    var K2 = K(), size = obj.userData.size;
    var D = size.z, front = D / 2;
    var doorX = (obj.userData.plan && obj.userData.plan.front) ? obj.userData.plan.front.x : 0;
    var trim = K2.mat(obj.userData.trimColour || '#f5ebd3', 0.72);
    var g = new THREE.Group();
    /* letterboxes and a name plate beside the door */
    var bx = doorX + 1.15;
    if (Math.abs(bx) > size.x / 2 - 0.3) bx = doorX - 1.15;
    g.add(K2.box(0.42, 0.62, 0.1, trim, bx, 1.15, front + 0.06));
    for (var i = 0; i < 3; i++) {
      g.add(K2.box(0.3, 0.05, 0.03, K2.mat('#4a4a44', 0.7), bx, 1.32 - i * 0.17, front + 0.12));
    }
    g.add(K2.box(0.5, 0.16, 0.04, K2.mat('#f5efdE', 0.6), bx, 1.62, front + 0.05));
    obj.add(merge(g));
    addAwning(obj, p, h, true);
  }

  /* one unit of a terrace row: party-wall stubs on both sides and an eave
     board that runs on past the corners, so the house reads as part of a
     row rather than a detached villa */
  function addTerrace(obj, p, h) {
    var K2 = K(), size = obj.userData.size;
    var W = size.x, D = size.z, H = size.height;
    var wall = K2.mat(obj.userData.wallColour || '#c8bca1', 0.85);
    var trim = K2.mat(obj.userData.trimColour || '#f5ebd3', 0.72);
    var g = new THREE.Group();
    [-1, 1].forEach(function (s) {
      g.add(K2.box(0.34, H, D * 0.96, wall, s * (W / 2 + 0.17), 0, 0));
    });
    g.add(K2.box(W + 1.0, 0.17, 0.34, trim, 0, H + 0.02, D / 2 + 0.12));
    g.add(K2.box(W + 1.0, 0.17, 0.34, trim, 0, H + 0.02, -D / 2 - 0.12));
    obj.add(merge(g));
    var o = obj.userData.overhang || (obj.userData.overhang = {});
    o.terrace = 0.5;
  }

  /* merge a dress group's parts by material, the way buildings.js merges
     its own, so a dressed house costs no extra draw calls */
  function merge(g) {
    K().merge(g);
    return g;
  }

  /* called from placement.js once the house stands in the world */
  function dress(obj, p) {
    var d = p.dress;
    if (!d || !obj || !obj.userData.size) return;
    if (obj.userData.doorSide && obj.userData.doorSide !== '+z') return;
    var h = hashOf(p.lot ? p.lot.id : (p.x + ',' + p.z));
    if (d.garage) addGarage(obj, p, h);
    if (d.bay) addBay(obj, p, h);
    if (d.flats) addFlats(obj, p, h);
    else if (d.awning) addAwning(obj, p, h, false);
    if (d.terrace) addTerrace(obj, p, h);
  }

  assign();
  return { assign: assign, dress: dress };
})();
