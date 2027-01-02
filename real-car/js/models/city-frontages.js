/* Real Car — js/models/city-frontages.js: the town's business blocks: shops
 * with flats above, a small office and a grocer with its loading bay.
 *
 * RC.models.buildings.frontage(variant, corner, apron) -> THREE.LOD
 *   variant 0..15: the form (variant % 4), its colours and its trade; 12 on
 *           is the narrow one for a tight corner
 *   corner  1 or -1: the +x or -x wall faces the cross street and has a
 *           shopfront too; 0: a party wall
 *   apron   m of paving from the front wall to the pavement
 *
 * The ground floor is hollow: userData.premises says where its door, walls
 * and room are, for js/shop-access.js to make it one he can walk into.
 *
 * Origin at the ground in the middle, front on +z. Named 'shop', so that it
 * stops, breaks and is repaired as the corner shop does. Load after
 * buildings.js. */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : global;
  var models = root.RC && root.RC.models;
  if (!models || !models.buildings) return;
  var kit = models.buildings.kit;

  var FORMS = [
    { w: 11, d: 10, storeys: 2 },   /* shop with a flat above */
    { w: 12, d: 10, storeys: 3 },   /* café under flats with balconies */
    { w: 13, d: 11, storeys: 3 },   /* small office */
    { w: 14, d: 11, storeys: 2 }    /* grocer, loading bay behind */
  ];
  var WALLS = ['#a4553f', '#d8c9a6', '#8f9aa0', '#b98a5e', '#e4ded2', '#7d5a4c'];
  var TRIM = ['#eee8da', '#3f4a52', '#f3f1ea', '#4a4038'];
  var PAINT = ['#2f5d3a', '#7a2e2e', '#24466b', '#55406a', '#8a5a1e', '#1f5c5c'];
  var TRADES = [
    ['BAKERY', 'CHEMIST', 'BOOKS'], ['CAFÉ', 'BISTRO', 'TEA ROOMS'],
    ['SOLICITORS', 'ACCOUNTANTS', 'ESTATE AGENT'], ['GROCER', 'HARDWARE', 'GREENGROCER']
  ];
  var GROUND = 3.7, STOREY = 3, DEEP = 0.9;   /* DEEP: the shopfront's recess */
  var SET = 0.3;          /* m the windows stand back from the piers' line */
  var FLOOR = 0.08, WALL = 0.15;
  var DOOR = 0.48;        /* m, half the doorway between its jambs */

  function formOf(variant) {
    var f = FORMS[(variant >>> 0) % 4];
    return variant >= 12 ? { w: 8.4, d: 9, storeys: f.storeys } : f;
  }

  /* The sign face itself: the trade's wording on its paint. */
  function signFace(text, bg, band) {
    var cv = kit.canvas(512, 64, function (g, w, h) {
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      g.fillStyle = '#f7f1e1';
      g.font = 'bold 40px Georgia, serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(text, w / 2, h / 2 + 2);
    });
    if (!cv) return null;
    var map = kit.texture(cv);
    return band === 'far' ? new THREE.MeshLambertMaterial({ map: map }) :
      new THREE.MeshStandardMaterial({ map: map, roughness: 0.6 });
  }

  function signs(text, bg, band) {
    /* one material per wording, colour and band, shared town-wide (shop-plan.js) */
    var plan = root.RC.shopPlan;
    var mat = plan ? plan.sign(text, bg, band, function () { return signFace(text, bg, band); }) :
      signFace(text, bg, band);
    return mat || kit.mat(bg, 0.6);
  }

  /* flat quads in one geometry, six corners to each; a colour if they have one */
  function quads(panes) {
    var pos = [], nor = [], uv = [], col = [];
    var base = new THREE.PlaneGeometry(1, 1).toNonIndexed();
    var at = new THREE.Object3D(), v = new THREE.Vector3(), turn = new THREE.Matrix3();
    panes.forEach(function (p) {
      at.position.set(p.x, p.y, p.z);
      at.rotation.y = p.r;
      at.scale.set(p.w, p.h, 1);
      at.updateMatrix();
      turn.getNormalMatrix(at.matrix);
      for (var i = 0; i < 6; i++) {
        v.fromBufferAttribute(base.attributes.position, i).applyMatrix4(at.matrix);
        pos.push(v.x, v.y, v.z);
        v.fromBufferAttribute(base.attributes.normal, i).applyMatrix3(turn).normalize();
        nor.push(v.x, v.y, v.z);
        uv.push(base.attributes.uv.getX(i), base.attributes.uv.getY(i));
        if (p.c) { var c = new THREE.Color(p.c); col.push(c.r, c.g, c.b); }
      }
    });
    base.dispose();
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (col.length) geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return geo;
  }

  /* a blast looks for the panes by this mesh's name. A shop window is seen
     through from both sides */
  function glassMesh(panes, band, clear) {
    var material = band === 'far' ? new THREE.MeshLambertMaterial({ color: '#46606f' }) :
      new THREE.MeshStandardMaterial({ color: '#7fa0b4', roughness: 0.08, metalness: 0.4,
        transparent: true, opacity: clear ? 0.2 : 0.55, depthWrite: false,
        side: clear ? THREE.DoubleSide : THREE.FrontSide, forceSinglePass: true });
    var mesh = new THREE.Mesh(quads(panes), material);
    mesh.name = 'window-glass';
    return mesh;
  }

  /* what stands behind the panes and is lit after dark: the shops and a
     window in three upstairs. By day a dark room or a drawn curtain */
  function litMesh(lamps, band) {
    var Kind = band === 'far' ? THREE.MeshLambertMaterial : THREE.MeshStandardMaterial;
    var material = new Kind({ vertexColors: true, emissive: '#ffc675', emissiveIntensity: 0.6 });
    material.onBeforeCompile = kit.lit;
    var mesh = new THREE.Mesh(quads(lamps), material);
    mesh.name = 'night-windows';
    return mesh;
  }

  function level(variant, corner, apron, band) {
    var v = variant >>> 0, kind = v % 4, f = formOf(v);
    var W = f.w, D = f.d, H = GROUND + (f.storeys - 1) * STOREY;
    var wall = WALLS[(v * 5 + 1) % WALLS.length], trim = TRIM[(v >>> 1) % TRIM.length];
    var paint = PAINT[(v * 7 + 3) % PAINT.length];
    var near = band === 'full';
    var g = new THREE.Group(), panes = [], mats = {};
    /* the upper windows, for the rooms behind them, and what stands behind
       their glass while those are not drawn */
    var openings = [], blind = [];
    g.name = 'shop';
    function mat(c) { return mats[c] || (mats[c] = kit.mat(c, 0.75)); }
    function box(w, h, d, c, x, y, z) {
      var m = kit.box(w, h, d, mat(c), x, y, z);
      g.add(m);
      return m;
    }

    /* the four faces: u runs along the wall, out is away from it */
    var faces = {
      front: { r: 0, len: W, half: D / 2 }, back: { r: Math.PI, len: W, half: D / 2 },
      right: { r: Math.PI / 2, len: D, half: W / 2 }, left: { r: -Math.PI / 2, len: D, half: W / 2 }
    };
    function place(face, u, out) {
      var s = Math.sin(face.r), c = Math.cos(face.r);
      return { x: u * c + (face.half + out) * s, z: -u * s + (face.half + out) * c };
    }
    function on(face, u, y, w, h, t, c, out) {
      var p = place(face, u, out + t / 2);
      var side = Math.abs(Math.sin(face.r)) > 0.5;
      return box(side ? t : w, h, side ? w : t, c, p.x, y, p.z);
    }
    function pane(face, u, y, w, h, out) {
      var p = place(face, u, out);
      panes.push({ x: p.x, y: y + h / 2, z: p.z, r: face.r, w: w, h: h });
    }

    var street = [faces.front];
    if (corner) street.push(corner > 0 ? faces.right : faces.left);

    /* ground floor: a room, its door set back behind piers where it faces a
       street, its windows between them */
    var x0 = -W / 2 + (corner < 0 ? SET : 0), x1 = W / 2 - (corner > 0 ? SET : 0);
    var z1 = D / 2 - DEEP, zw = D / 2 - SET;
    box(x1 - x0, FLOOR, zw + D / 2, '#9a8264', (x0 + x1) / 2, 0, (zw - D / 2) / 2);
    box(x1 - x0, GROUND, WALL, wall, (x0 + x1) / 2, 0, -D / 2 + WALL / 2);
    [-1, 1].forEach(function (s) {
      if (s !== corner) box(WALL, GROUND, zw + D / 2, wall, s * (W / 2 - WALL / 2), 0, (zw - D / 2) / 2);
    });
    /* what is solid from both sides, and what is behind glass, on the plan */
    var jambs = [], windows = [], shop = [], door = null;
    function solid(ax, az, bx, bz) {
      jambs.push({ x0: Math.min(ax, bx), x1: Math.max(ax, bx), z0: Math.min(az, bz), z1: Math.max(az, bz) });
    }
    if (corner) solid(corner * (W / 2 - SET - 0.06), -D / 2, corner * (W / 2 - SET + 0.06), zw);
    /* upper floors reach out over it: walls that face out only, so that the
       street shows from inside, and a floor open over the stairs */
    var well = models.shopUpperFloors.layout({ x0: x0 + (corner < 0 ? 0.06 : WALL),
      x1: x1 - (corner > 0 ? 0.06 : WALL), z0: -D / 2 + WALL, corner: corner }, FLOOR, f.storeys);
    [faces.front, faces.back, faces.left, faces.right].forEach(function (face) {
      var p = place(face, 0, 0);
      var skin = kit.plane(face.len, H - GROUND, mat(wall), p.x, (H + GROUND) / 2, p.z);
      skin.rotation.y = face.r;
      g.add(skin);
    });
    (function (hole) {
      var X = W / 2 + 0.08, Z = D / 2 + 0.08;
      [[-X, hole.x0, -Z, Z], [hole.x1, X, -Z, Z], [hole.x0, hole.x1, -Z, hole.z0], [hole.x0, hole.x1, hole.z1, Z]]
        .forEach(function (r) {
          box(r[1] - r[0], 0.085, r[3] - r[2], trim, (r[0] + r[1]) / 2, GROUND - 0.09, (r[2] + r[3]) / 2);
        });
    })(well.openings[0]);
    box(W + 0.3, 0.25, D + 0.3, trim, 0, H, 0);
    [[0, D / 2 - 0.1, W, 0.2], [0, -D / 2 + 0.1, W, 0.2], [-W / 2 + 0.1, 0, 0.2, D], [W / 2 - 0.1, 0, 0.2, D]]
      .forEach(function (p) { box(p[2], 0.55, p[3], wall, p[0], H + 0.25, p[1]); });

    street.forEach(function (face, i) {
      var len = face.len, bays = Math.max(2, Math.round(len / 3.6)), bay = (len - 0.5) / bays;
      /* one way in, from the front */
      var doorBay = face !== faces.front ? -1 : kind === 2 ? Math.floor(bays / 2) : v % bays;
      for (var b = 0; b <= bays; b++) {
        on(face, -len / 2 + 0.25 + b * bay, 0, b % bays ? 0.22 : 0.5, b % bays ? 2.75 : GROUND, 0.34,
          b % bays ? paint : trim, -0.34);
      }
      for (var j = 0; j < bays; j++) {
        var u = -len / 2 + 0.25 + (j + 0.5) * bay, wide = bay - 0.3;
        /* a wall behind the sign, over the opening */
        on(face, u, 2.65, bay, GROUND - 2.65, 0.06, wall, -0.4);
        if (j === doorBay) {
          /* the entrance stands further back than the windows */
          door = { x: u, z: z1 };
          var left = u - bay / 2, right = u + bay / 2;
          [[left, u - DOOR], [u + DOOR, right]].forEach(function (part) {
            var wide2 = part[1] - part[0], mid = (part[0] + part[1]) / 2;
            box(wide2, 0.55, 0.12, paint, mid, 0, z1 - 0.06);
            box(0.08, 2.1, 0.12, paint, part[0] === u + DOOR ? part[0] + 0.04 : part[1] - 0.04, 0.55, z1 - 0.06);
            shop.push({ x: mid, y: 1.6, z: z1 - 0.06, r: 0, w: wide2, h: 2.1 });
            windows.push([mid, z1, wide2, 2.1, 0.55 - FLOOR]);
            solid(part[0], z1 - WALL, part[1], z1);
          });
          box(bay, 2.65 - FLOOR - 2.08, WALL, wall, u, FLOOR + 2.08, z1 - WALL / 2);
          /* glazed returns from the door out to the windows beside it */
          [-1, 1].forEach(function (s) {
            if ((s < 0 && j === 0) || (s > 0 && j === bays - 1)) return;
            var bx = u + s * bay / 2;
            box(0.08, 0.55, zw - z1, paint, bx, 0, (z1 + zw) / 2);
            shop.push({ x: bx, y: 1.6, z: (z1 + zw) / 2, r: -s * Math.PI / 2, w: zw - z1, h: 2.1 });
            solid(bx - 0.06, z1 - 0.1, bx + 0.06, D / 2);
          });
          continue;
        }
        /* stall riser, window and a display standing behind the glass */
        on(face, u, 0, wide + 0.1, 0.55, 0.12, paint, -0.4);
        var glass = place(face, u, -SET);
        shop.push({ x: glass.x, y: 1.6, z: glass.z, r: face.r, w: wide + 0.1, h: 2.1 });
        on(face, u, 2.6, wide, 0.1, 0.12, paint, -0.4);
        if (face === faces.front) {
          windows.push([u, zw, wide, 2.05, 0.55 - FLOOR]);
          /* the display: as far into the room as its shelf */
          solid(u - bay / 2, z1 - 0.05, u + bay / 2, D / 2);
        }
        if (kind === 2) {       /* an office shows its blinds, half up */
          for (var sl = 0; sl < (near ? 3 : 0); sl++) {
            on(face, u, 2.15 + sl * 0.14, wide - 0.15, 0.09, 0.03, '#d6d2c6', -0.42);
          }
          continue;
        }
        if (!near) continue;
        on(face, u, 0.55, wide - 0.25, 0.08, 0.4, '#b9976c', -0.75);
        if (root.RC.shopRetail && root.RC.shopRetail.window(TRADES[kind][(v >>> 2) % 3], wide - 0.3,
          function (du, y, w, h, c) {
            on(face, u + (face === faces.left || face === faces.front ? du : -du), y, w, h, 0.2, c, -0.65);
          })) continue;
        for (var k = 0; k * 0.42 < wide - 0.5; k++) {
          var ku = u - wide / 2 + 0.35 + k * 0.42, n = v + j * 3 + k;
          on(face, ku, 0.63, 0.24, 0.2 + (n % 3) * 0.12, 0.2, PAINT[n % PAINT.length], -0.65);
        }
      }
      /* fascia with the trade's name, and an awning on most */
      on(face, 0, 2.75, len - 1, 0.65, 0.08, paint, -0.08);
      var sign = kit.plane(Math.min(5.5, len - 1), 0.6,
        signs(TRADES[kind][(v >>> 2) % 3], paint, band), 0, 0, 0);
      var at = place(face, 0, 0.012);
      sign.position.set(at.x, 3.07, at.z);
      sign.rotation.y = face.r;
      g.add(sign);
      if (kind !== 2) {
        var cloth = on(face, 0, 2.68, len - 0.9, 0.07, 1.15, v % 3 ? paint : '#d8cfb8', -0.1);
        cloth.rotation[face === faces.front ? 'x' : 'z'] = face === faces.left ? 0.22 :
          face === faces.right ? -0.22 : 0.22;
      }
    });

    /* windows of the upper floors, all round: a side may be open to a gap */
    var seen = [faces.front, faces.back, faces.left, faces.right], glow = [];
    seen.forEach(function (face) {
      var narrow = face !== faces.front && street.indexOf(face) < 0 && face !== faces.back;
      var n = narrow ? 2 : Math.max(2, Math.round(face.len / (kind === 2 ? 2.4 : 2.9)));
      var step = face.len / n, w = kind === 2 ? step - 0.45 : 1.15, h = kind === 2 ? 1.75 : 1.5;
      for (var s = 0; s < f.storeys - 1; s++) {
        var y = GROUND + s * STOREY + (kind === 2 ? 0.65 : 0.85);
        for (var i = 0; i < n; i++) {
          var u = -face.len / 2 + (i + 0.5) * step;
          on(face, u, y - 0.06, w + 0.2, 0.06, 0.04, trim, 0);
          on(face, u, y + h, w + 0.2, 0.06, 0.04, trim, 0);
          on(face, u - w / 2 - 0.05, y, 0.1, h, 0.04, trim, 0);
          on(face, u + w / 2 + 0.05, y, 0.1, h, 0.04, trim, 0);
          var at = place(face, u, 0.05), dark = (v + i + s) % 3;
          (dark ? blind : glow).push({ x: at.x, y: y + h / 2, z: at.z, r: face.r, w: w, h: h,
            c: dark ? '#35424c' : '#8c8474' });
          openings.push([place(face, u, 0).x, place(face, u, 0).z, w, h, y]);
          pane(face, u, y, w, h, 0.075);
          if (!near) continue;
          on(face, u, y, 0.06, h, 0.05, trim, 0.05);
          on(face, u, y - 0.14, w + 0.35, 0.1, 0.2, trim, 0);
        }
        if (kind === 1 && face === faces.front) {          /* balconies */
          var floor = GROUND + s * STOREY + 0.2;
          for (var bi = 0; bi < n; bi += 2) {
            var bu = -face.len / 2 + (bi + 0.5) * step;
            on(face, bu, floor, 1.9, 0.14, 0.85, '#9c9890', 0);
            on(face, bu, floor + 1.05, 1.9, 0.06, 0.06, '#2c3034', 0.79);
            for (var r = -4; r <= 4; r++) on(face, bu + r * 0.23, floor + 0.14, 0.04, 0.91, 0.04, '#2c3034', 0.8);
          }
        }
      }
    });

    /* the back: service door, and the grocer's loading bay off the alley */
    on(faces.back, W / 2 - 1.4, 0, 1, 2.2, 0.06, paint, 0);
    if (kind === 3) {
      on(faces.back, -1.5, 0.9, 3.4, 2.3, 0.05, '#9ea3a6', 0);
      for (var slat = 0; slat < 11 && near; slat++) on(faces.back, -1.5, 1 + slat * 0.2, 3.4, 0.03, 0.02, '#6c7174', 0.05);
      on(faces.back, -1.5, 0, 4, 0.9, 0.5, '#77736c', 0);
      on(faces.back, -1.5, 3.25, 4.2, 0.1, 0.8, '#5b6166', 0);
    }

    /* roof plant and stair head */
    box(2.2, 1.1, 1.8, '#a7a9a8', -W / 5, H + 0.25, -D / 6);
    box(1.8, 1.9, 2, wall, W / 4, H + 0.25, -D / 4);
    if (near) {
      box(0.9, 0.5, 0.9, '#6f7375', W / 8, H + 0.25, D / 6);
      box(0.25, 0.9, 0.25, '#55595c', -W / 3, H + 0.25, D / 5);
    }

    /* paving: to the pavement, round the corner, and the alley behind */
    function paving(w, d, x, z) { box(w, 0.06, d, '#b4aea3', x, 0, z).castShadow = false; }
    if (apron > 0) paving(W + (corner ? 1 : 0), apron + DEEP, corner * 0.5, D / 2 - DEEP + (apron + DEEP) / 2);
    if (corner) paving(1 + DEEP, D, corner * (W / 2 + (1 - DEEP) / 2), 0);
    box(W, 0.04, 3, '#77756f', 0, 0, -D / 2 - 1.5).castShadow = false;

    g.userData.size = { x: W, z: D, height: H };
    g.userData.doorSide = '+z';
    g.userData.frontage = { kind: kind, corner: corner };
    var plan = {
      commercial: true, floorY: FLOOR, front: door, stairs: well, doors: [], windows: windows,
      outline: [[x0, z1], [x1, z1], [x1, -D / 2], [x0, -D / 2]]
    };
    var trade = TRADES[kind][(v >>> 2) % 3];
    g.userData.storeys = f.storeys;
    g.userData.premises = {
      trade: trade, plan: plan, jambs: jambs,
      upper: { kind: kind, variant: v, w: W, d: D, windows: openings },
      /* the room's inner faces, and the windows' line beyond its door */
      room: { x0: x0 + (corner < 0 ? 0.06 : WALL), x1: x1 - (corner > 0 ? 0.06 : WALL),
        z0: -D / 2 + WALL, z1: z1 - WALL, height: GROUND - 0.1 - FLOOR, corner: corner }
    };
    if (root.RC.businessParts) root.RC.businessParts.attach(g, 'frontage');
    var hinge = kit.door(plan, { trim: trim, door: paint, plain: true }, mat(trim), band,
      function (w, h, d, material, x, y, z) { g.add(kit.box(w, h, d, material, x, y, z)); });
    kit.merge(g);
    g.add(hinge);
    var behind = new THREE.Group();
    behind.name = 'upper-blind';
    if (blind.length) {
      var shade = litMesh(blind, band);
      shade.material.emissiveIntensity = 0;
      shade.material.onBeforeCompile = function () {};
      shade.name = 'dark-windows';
      behind.add(shade);
    }
    if (glow.length) behind.add(litMesh(glow, band));
    g.add(behind);
    g.add(glassMesh(panes, band));
    g.add(glassMesh(shop, band, true));
    return g;
  }

  /* A level wears a look: its parts and what hangs on the door's hinge. The
     level and the hinge stay themselves, as does whatever else others have
     put in (the room seen from the street). */
  function lookOf(g) {
    var hinge = g.getObjectByName('front-door');
    var parts = g.children.filter(function (o) { return o !== hinge; });
    parts.forEach(function (o) { o.userData.ofLook = true; });
    return { parts: parts, door: hinge.children.slice() };
  }
  function wear(g, look) {
    var hinge = g.getObjectByName('front-door'), blind = g.getObjectByName('upper-blind');
    g.children.filter(function (o) { return o.userData.ofLook; }).forEach(function (o) { g.remove(o); });
    look.parts.forEach(function (o) {
      if (o.name === 'upper-blind') o.visible = blind.visible;
      g.add(o);
    });
    hinge.clear();
    look.door.forEach(function (o) { hinge.add(o); });
    g.updateMatrixWorld(true);
  }
  function meshes(look, fn) {
    look.parts.concat(look.door).forEach(function (part) {
      part.traverse(function (o) { if (o.isMesh) fn(o); });
    });
  }
  /* snow lies on it from its first frame, so its shader is compiled once */
  function snowed(look) {
    var snow = root.RC.snowCover;
    if (snow) meshes(look, function (o) { if (o.name !== 'window-glass') snow.patch(o.material); });
  }
  /* what a look made for itself; the distant front's is never given here */
  function free(look) {
    meshes(look, function (o) {
      o.geometry.dispose();
      if (o.material.userData.shared) return;
      if (o.material.map) o.material.map.dispose();
      o.material.dispose();
    });
  }

  models.buildings.frontage = function (variant, corner, apron) {
    function build(band) { return level(variant || 0, corner || 0, apron || 0, band); }
    if (!root.RC.buildingStream) {
      var whole = kit.lod('shop', build);
      whole.userData.premises = whole.levels[0].object.userData.premises;
      return whole;
    }
    /* until he comes near, every level wears the distant front */
    var front = kit.atBand('far', build);
    function plain() {
      var copy = front.clone();
      copy.userData = front.userData;
      return copy;
    }
    var lod = kit.lod('shop', function (band) {
      var g = band === 'far' ? front : plain();
      lookOf(g);
      return g;
    });
    var near = lod.levels.slice(0, 2).map(function (l) { return l.object; });
    root.RC.buildingStream.defer(lod, {
      reshapes: true,
      build: function* () {
        var full = lookOf(kit.atBand('full', build));
        if (near.length < 2) return [full];
        yield;
        return [full, lookOf(kit.atBand('mid', build))];
      },
      attach: function (looks) {
        looks.forEach(snowed);
        near.forEach(function (g, i) { wear(g, looks[i]); });
      },
      detach: function () { near.forEach(function (g) { wear(g, lookOf(plain())); }); },
      dispose: function (looks) { looks.forEach(free); }
    });
    return lod;
  };
  models.buildings.frontage.size = function (variant) {
    var f = formOf(variant);
    return [f.w, f.d];
  };
})();
