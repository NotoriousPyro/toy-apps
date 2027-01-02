/* Real Car — js/models/airport-rooms.js: the terminal, the hangar and the
 * control tower as places to walk into (js/shop-access.js).
 *
 * That takes a door in a wall facing the building's own +z. The terminal and
 * the tower have theirs on the west, so what js/models/airport.js builds is
 * turned a quarter inside its shell and the shell turned back: nothing moves
 * on the ground. Load after airport.js, civic-detail.js, terminal-fittings.js,
 * shop-upper-floors.js and building-access.js. */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : global;
  var RC = root.RC = root.RC || {};
  var models = RC.models = RC.models || {};

  var LEAF = 0.922;          /* the front door leaf, as every other one */
  var mats = {};

  function mat(colour, opacity) {
    var key = colour + '|' + (opacity || 1);
    return mats[key] || (mats[key] = new THREE.MeshStandardMaterial({
      color: colour, roughness: 0.7, emissive: colour, emissiveIntensity: 0.1,
      transparent: !!opacity, opacity: opacity || 1, depthWrite: !opacity,
      side: opacity ? THREE.DoubleSide : THREE.FrontSide
    }));
  }
  function box(to, w, h, d, material, x, y, z) {
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y + h / 2, z);
    to.add(mesh);
    return mesh;
  }
  function solid(x0, x1, z0, z1, top) { return { x0: x0, x1: x1, z0: z0, z1: z1, top: top || 3 }; }

  /* a box or a point of the model's frame, in the shell's: +PI/2 about y */
  function turned(b) { return solid(b.z0, b.z1, -b.x1, -b.x0, b.top); }

  /* the model in a shell of levels, its west now the shell's front */
  function turn(model) {
    var shell = new THREE.LOD(), level = new THREE.Group();
    shell.name = model.name;
    shell.userData = model.userData;
    var size = shell.userData.size;
    shell.userData.size = { x: size.z, z: size.x, height: size.height };
    shell.userData.doorSide = '+z';
    var civic = shell.userData.civicDetail;
    if (civic) {
      civic.windows = civic.windows.map(function (w) {
        return Object.assign({}, w, { x: w.z, z: -w.x, nx: w.nz || 0, nz: -w.nx || 0 });
      });
    }
    model.userData = {};
    model.name += '-model';       /* the shell is the building */
    model.rotation.y = Math.PI / 2;
    level.add(model);
    shell.addLevel(level, 0);
    shell.rotation.y = -Math.PI / 2;
    return shell;
  }

  /* the hinge js/homes.js swings: a frame round one pane */
  function frontDoor(floorY, z, colour) {
    var hinge = new THREE.Group();
    hinge.name = 'front-door';
    hinge.position.set(-LEAF / 2, floorY, z);
    [0.035, LEAF - 0.035].forEach(function (x) { box(hinge, 0.07, 2.06, 0.05, mat(colour), x, 0, 0); });
    [0, 1.98].forEach(function (y) { box(hinge, LEAF - 0.14, 0.08, 0.05, mat(colour), LEAF / 2, y, 0); });
    box(hinge, LEAF - 0.14, 1.9, 0.012, mat('#8fb4c4', 0.3), LEAF / 2, 0.08, 0);
    [-0.06, 0.06].forEach(function (d) { box(hinge, 0.04, 0.5, 0.04, mat('#d8dde0'), LEAF - 0.13, 0.8, d); });
    return hinge;
  }

  function premises(trade, floorY, outline, frontZ, room, more) {
    return Object.assign({ trade: trade, jambs: [],
      plan: { commercial: true, floorY: floorY, front: { x: 0, z: frontZ }, stairs: null,
        doors: [], windows: [], outline: outline },
      room: Object.assign({ corner: 0 }, room) }, more);
  }

  function rectangle(w, front, back) { return [[-w, front], [w, front], [w, back], [-w, back]]; }

  /* rooms as js/homes.js takes them */
  function floorGroup(group, floorY, height, colliders) {
    var out = new THREE.Group().add(group);
    out.userData = { floorY: floorY, height: height, colliders: colliders, doors: [], windows: [],
      valuables: [], pieces: [], rooms: [] };
    return out;
  }

  /* somebody on foot, friends too, within (rx, rz) of a place on the object */
  function near(object, x, z, rx, rz) {
    var who = RC.lanMotion ? RC.lanMotion.walkers() : [];
    var ps = RC.player && RC.player.state;
    if (ps && ps.mode === 'foot' && ps.pos) who.push(ps.pos);
    var at = new THREE.Vector3();
    return who.some(function (w) {
      object.worldToLocal(at.set(w.x, w.y || 0, w.z));
      return Math.abs(at.x - x) < rx && Math.abs(at.z - z) < rz;
    });
  }

  /* ---- the terminal: in at the west door, out to the apron by the gate ---- */

  var GATE = 5;              /* along the shell's east wall, toward the apron */

  function gate(level) {
    var leaves = [-1, 1].map(function (s) {
      var leaf = new THREE.Group();
      leaf.name = 'terminal-gate';
      [-0.52, 0.52].forEach(function (z) { box(leaf, 0.06, 2.52, 0.08, mat('#5a6068'), 0, 0.04, z); });
      box(leaf, 0.06, 0.08, 1.04, mat('#5a6068'), 0, 2.5, 0);
      box(leaf, 0.015, 2.46, 1, mat('#8fb4c4', 0.3), 0, 0.06, 0);
      leaf.position.set(7.35, 0, GATE + s * 0.56);
      leaf.userData.side = s;
      level.add(leaf);
      return leaf;
    });
    var open = 0, last = 0;
    leaves[0].children[0].onBeforeRender = function () {
      var now = performance.now(), dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      open = Math.max(0, Math.min(1, open + (near(level, 7.35, GATE, 2.6, 2) ? dt : -dt) / 0.7));
      leaves.forEach(function (leaf) {
        var z = GATE + leaf.userData.side * (0.56 + 0.98 * open);
        if (leaf.position.z === z) return;
        leaf.position.z = z;
        leaf.updateMatrixWorld(true);
      });
    };
  }

  function terminalPremises(shell) {
    var level = shell.levels[0].object;
    var walls = [
      { x0: -10, x1: 10, z0: -7.5, z1: -7.2 },
      { x0: -10, x1: -6.1, z0: 7.2, z1: 7.5 }, { x0: -3.9, x1: 10, z0: 7.2, z1: 7.5 },
      { x0: 9.7, x1: 10, z0: -7.5, z1: 7.5 },
      { x0: -10, x1: -9.7, z0: -7.5, z1: -0.48 }, { x0: -10, x1: -9.7, z0: 0.48, z1: 7.5 }
    ];
    var fittings = shell.userData.fittings ? shell.userData.fittings.colliders : [];
    /* the wide entrance: one leaf that opens between two fixed panes */
    [-1, 1].forEach(function (s) {
      box(level, 0.72, 2.76, 0.03, mat('#8fb4c4', 0.3), s * 0.84, 0, 9.85);
      box(level, 0.07, 2.8, 0.1, mat('#f0ece0'), s * 0.5, 0, 9.85);
    });
    box(level, 0.93, 0.68, 0.03, mat('#8fb4c4', 0.3), 0, 2.1, 9.85);
    level.add(frontDoor(0.04, 9.85, '#44546a'));
    gate(level);
    return premises('TERMINAL', 0.04, rectangle(7.5, 10, -10), 9.85,
      { x0: -7.2, x1: 7.2, z0: -9.7, z1: 9.7, height: 5.8 },
      { bare: true, solids: walls.concat(fittings).map(turned) });
  }

  /* ---- the control tower: three steep flights up to the cab ---- */

  var CAB = 9.25, FOOT = 0.08, RISE = (CAB - FOOT) / 3;
  var HALF = 2, DOOR_Z = 2.94;
  var CAB_R = 3.2;           /* the glazed cab of js/models/airport.js */
  /* the flights stand against the side away from the runway */
  var STAIRS = { side: -1, levels: [0, RISE, RISE * 2, RISE * 3], flights: [], openings: [], landings: [] };
  [1, 2, 3].forEach(function (k) {
    STAIRS.flights.push({ x0: -1.9, x1: -0.95, zBottom: 1.1, zTop: -1.1,
      from: STAIRS.levels[k - 1], to: STAIRS.levels[k], steps: 16 });
    STAIRS.openings.push({ level: k, x0: -1.9, z0: -1.1, x1: -0.95, z1: 1.1 });
  });

  function towerFloor(plan, fittings, k) {
    var g = new THREE.Group(), colliders = [], y = FOOT + STAIRS.levels[k];
    var top = k === 3, base = k ? y : 0, floor = y - base, H = top ? 2 : RISE - 0.14;
    var hole = STAIRS.openings[k - 1], above = STAIRS.openings[k];
    function slab(at, thick, colour, open, half) {
      (open ? [[-half, open.x0, -half, half], [open.x1, half, -half, half],
        [open.x0, open.x1, -half, open.z0], [open.x0, open.x1, open.z1, half]] :
        [[-half, half, -half, half]]).forEach(function (c) {
        if (c[1] - c[0] > 0.01) box(g, c[1] - c[0], thick, c[3] - c[2], mat(colour), (c[0] + c[1]) / 2, at, (c[2] + c[3]) / 2);
      });
    }
    /* the cab's floor is the tower's own ring */
    if (!top) slab(floor - (k ? 0.13 : 0.05), k ? 0.125 : 0.05, '#77736a', hole, HALF);
    var half = top ? 2.2 : HALF;
    if (!top) {
      slab(floor + H - 0.02, 0.02, '#e8e4da', above, HALF);
      var wall = mat('#d3cfc0');
      box(g, HALF * 2, H, 0.06, wall, 0, floor, -HALF - 0.03);
      [-1, 1].forEach(function (s) { box(g, 0.06, H, HALF * 2, wall, s * (HALF + 0.03), floor, 0); });
      if (k) box(g, HALF * 2, H, 0.06, wall, 0, floor, HALF + 0.03);
      else {
        [-1, 1].forEach(function (s) {
          box(g, HALF - 0.5, H, 0.06, wall, s * (HALF + 0.5) / 2, floor, HALF + 0.03);
          /* the passage through the shaft's wall */
          box(g, 0.06, 2.2, DOOR_Z - HALF, wall, s * 0.53, floor, (HALF + DOOR_Z) / 2);
          colliders.push(solid(s * 0.5 - 0.06, s * 0.5 + 0.06, HALF, DOOR_Z + 0.1));
        });
        box(g, 1, H - 2.15, 0.06, wall, 0, floor + 2.15, HALF + 0.03);
        box(g, 1.12, 0.06, DOOR_Z - HALF, wall, 0, floor + 2.16, (HALF + DOOR_Z) / 2);
        box(g, 1, 0.05, DOOR_Z - HALF, mat('#77736a'), 0, floor - 0.05, (HALF + DOOR_Z) / 2);
      }
      box(g, 0.5, 0.06, 0.5, mat('#fff3d6'), 0.7, floor + H - 0.08, 0);
    }
    [-1, 1].forEach(function (s) {
      colliders.push(solid(s * half - (s > 0 ? 0 : 0.3), s * half + (s > 0 ? 0.3 : 0), -half - 0.3, half + 0.3));
    });
    colliders.push(solid(-half, half, -half - 0.3, -half));
    if (k) colliders.push(solid(-half, half, half, half + 0.3));
    else [-1, 1].forEach(function (s) { colliders.push(solid(s * 1.25 - 0.75, s * 1.25 + 0.75, HALF, HALF + 0.2)); });
    if (!k) {
      models.shopUpperFloors.stairs({ group: g, colliders: colliders }, plan);
    } else {
      colliders.push(solid(hole.x1 - 0.04, hole.x1 + 0.02, hole.z0, hole.z1, 1.01));
      box(g, 0.05, 0.05, hole.z1 - hole.z0, mat('#3a3f45'), hole.x1, floor + 0.95, 0);
      [hole.z0, 0, hole.z1].forEach(function (z) { box(g, 0.05, 0.95, 0.05, mat('#3a3f45'), hole.x1, floor, z); });
      if (top) {
        box(g, hole.x1 - hole.x0, 0.05, 0.05, mat('#3a3f45'), (hole.x0 + hole.x1) / 2, floor + 0.95, hole.z1);
        colliders.push(solid(hole.x0, hole.x1, hole.z1 - 0.03, hole.z1 + 0.03, 1.01));
        fittings.forEach(function (c) { colliders.push(c); });
      }
    }
    var out = floorGroup(g, y, H, colliders);
    out.position.y = base;
    /* the cab is glass from its floor up on every side: [x, z, width, height, sill] */
    if (top) out.userData.windows = [[0, -CAB_R], [CAB_R, 0], [0, CAB_R], [-CAB_R, 0]].map(
      function (at) { return at.concat(CAB_R * 2, H, 0); });
    return out;
  }

  function towerPremises(shell) {
    var level = shell.levels[0].object;
    var cabin = shell.userData.cabin;
    var fittings = (cabin ? cabin.colliders : []).map(function (c) {
      var t = turned(c);
      t.top = c.top - CAB;
      return t;
    });
    level.add(frontDoor(FOOT, DOOR_Z, '#44546a'));
    var p = premises('TOWER', FOOT, rectangle(HALF, DOOR_Z, -HALF), DOOR_Z,
      { x0: -HALF, x1: HALF, z0: -HALF, z1: HALF, height: RISE - 0.14 });
    p.plan.stairs = STAIRS;
    p.build = function (k) { return towerFloor(p.plan, fittings, k); };
    p.stand = function () { return new THREE.Group(); };
    return p;
  }

  /* ---- the hangar: its two great doors roll aside ---- */

  var HW = 12.5, HD = 9, HH = 7, MOUTH = 8, TALL = 5.5;

  /* the painted block loses its front face, and the doors their painting:
     real walls round the opening instead */
  function openFront(level) {
    var flat = [], skin = mat('#b8bcc0');
    level.children.slice().forEach(function (o) {
      var p = o.geometry && o.geometry.parameters;
      if (!p) return;
      if (p.width === HW * 2 && p.height === HH && p.depth === HD * 2) {
        var geo = o.geometry.clone(), index = Array.from(geo.index.array);
        /* BoxGeometry's faces go +x -x +y -y +z -z, six corners each; the
           top would be a ceiling under the roof once the walls are cut */
        index.splice(24, 6);
        index.splice(12, 6);
        geo.setIndex(index);
        geo.clearGroups();
        o.geometry = geo;
        if (Array.isArray(o.material)) o.material = o.material[0];
      } else if (p.height === TALL && (p.width === MOUTH * 2 || p.width === 0.25)) flat.push(o);
    });
    flat.forEach(function (o) { level.remove(o); });
    [-1, 1].forEach(function (s) {
      box(level, HW - MOUTH, HH, 0.2, skin, s * (HW + MOUTH) / 2, 0, HD - 0.1);
    });
    box(level, MOUTH * 2, HH - TALL, 0.2, skin, 0, TALL, HD - 0.1);
  }

  function hangarControl(shell, plan, doors) {
    var leaves = [];
    shell.levels.forEach(function (l) {
      openFront(l.object);
      [-1, 1].forEach(function (s) {
        var leaf = new THREE.Group();
        leaf.name = 'hangar-door';
        box(leaf, MOUTH, TALL, 0.16, mat('#5a6068'), s * MOUTH / 2, 0, HD + 0.14);
        for (var i = 0; i < 4; i++) box(leaf, 0.2, TALL, 0.08, mat('#3a4048'), s * (0.3 + i * 2.2), 0, HD + 0.25);
        leaf.userData.side = s;
        l.object.add(leaf);
        leaves.push(leaf);
      });
    });
    var angle = 0;
    var control = {
      maxAngle: 1.65,
      opening: { x: 0, z: HD, width: LEAF, height: 2.05, floorY: plan.floorY, depth: 0.15,
        slide: true },
      get angle() { return angle; },
      set angle(a) {
        angle = Math.max(0, Math.min(control.maxAngle, a));
        var open = angle / control.maxAngle;
        leaves.forEach(function (leaf) {
          leaf.position.x = leaf.userData.side * MOUTH * 0.94 * open;
          leaf.updateMatrixWorld(true);
        });
        doors.forEach(function (c, n) {
          var s = n ? 1 : -1, inner = s * MOUTH * 0.94 * open;
          c.x0 = Math.min(inner, s * MOUTH);
          c.x1 = Math.max(inner, s * MOUTH);
        });
      },
      bounds: function () {
        return new THREE.Box3(new THREE.Vector3(-MOUTH, 0, HD), new THREE.Vector3(MOUTH, TALL, HD + 0.3));
      }
    };
    return control;
  }

  function hangarRoom(doors) {
    var g = new THREE.Group(), colliders = [];
    function put(w, h, d, colour, x, y, z, hard) {
      box(g, w, h, d, mat(colour), x, y, z);
      if (hard) colliders.push(solid(x - w / 2, x + w / 2, z - d / 2, z + d / 2, y + h));
    }
    put(HW * 2 - 0.4, 0.03, HD * 2 - 0.3, '#8d8f8c', 0, 0, 0);
    put(HW * 2 - 0.4, HH, 0.08, '#a9adb0', 0, 0, -HD + 0.14, true);
    [-1, 1].forEach(function (s) {
      put(0.08, HH, HD * 2 - 0.3, '#a9adb0', s * (HW - 0.16), 0, 0, true);
      put(HW - MOUTH, HH, 0.08, '#a9adb0', s * (HW + MOUTH) / 2, 0, HD - 0.24, true);
      /* the guide line in from the door */
      put(0.15, 0.005, 12, '#d8b531', s * 5, 0.03, 1);
    });
    /* workbench and tool board along the back */
    put(6, 0.08, 0.9, '#7a5a3a', -6, 0.86, -8.3);
    put(5.8, 0.86, 0.75, '#5a6470', -6, 0, -8.3, true);
    put(5, 1.2, 0.05, '#3a3f45', -6, 1.4, -8.8);
    for (var i = 0; i < 12; i++) put(0.08, 0.5, 0.05, '#c7ccd0', -8.2 + i * 0.4, 1.7, -8.76);
    /* tool chests, oil drums, spare wheels and a crate */
    [1, 2.4, 3.8].forEach(function (x) { put(1.1, 1.15, 0.65, '#b0332b', x, 0, -8.4, true); });
    [[9.6, -8], [10.5, -8], [10.1, -7.2], [11.4, -8.1]].forEach(function (d) { put(0.6, 0.9, 0.6, '#2f5d8a', d[0], 0, d[1], true); });
    for (var w = 0; w < 3; w++) put(0.9, 0.28, 0.9, '#1d1f22', -11.3, w * 0.29, -6.5, true);
    put(1.6, 1.1, 1.2, '#8a6a42', 10.8, 0, 2, true);
    /* an engine on its stand and a wheeled work platform */
    put(1.4, 0.7, 0.9, '#5f666d', 8, 0, -3, true);
    put(1.7, 0.75, 0.8, '#9aa0a6', 8, 0.7, -3);
    put(0.5, 0.5, 0.3, '#3a3f45', 8, 0.82, -2.45);
    put(0.12, 1.9, 0.12, '#1d1f22', 8, 0.2, -2.25);
    put(2.4, 0.12, 1.1, '#d8b531', -9, 1.4, -1, true);
    [[-10.1, -1.45], [-10.1, -0.55], [-7.9, -1.45], [-7.9, -0.55]].forEach(function (p) { put(0.1, 1.4, 0.1, '#d8b531', p[0], 0, p[1]); });
    [-1, 1].forEach(function (s) {
      /* strip lights on the side walls, between the roof posts */
      for (var k = 0; k < 2; k++) put(0.1, 0.12, 2.4, '#fff3d6', s * (HW - 0.25), HH - 0.6, -2.25 + k * 4.5);
    });
    doors.forEach(function (c) { colliders.push(c); });
    return floorGroup(g, 0.03, HH, colliders);
  }

  function hangarPremises() {
    var doors = [solid(-MOUTH, 0, HD - 0.1, HD + 0.2, 5.5), solid(0, MOUTH, HD - 0.1, HD + 0.2, 5.5)];
    var p = premises('HANGAR', 0.03, rectangle(HW, HD, -HD), HD,
      { x0: -HW + 0.2, x1: HW - 0.2, z0: -HD + 0.2, z1: HD - 0.2, height: HH });
    p.control = function (shell) { return hangarControl(shell, p.plan, doors); };
    p.build = function () { return hangarRoom(doors); };
    p.stand = function () { return new THREE.Group(); };
    return p;
  }

  /* ---- wiring ---- */

  var airport = models.airport;
  ['terminal', 'controlTower'].forEach(function (name) {
    if (!airport || !airport[name]) return;
    var make = airport[name];
    airport[name] = function () { return turn(make.apply(this, arguments)); };
  });
  if (RC.buildingAccess) {
    RC.buildingAccess.provide('airport.terminal', function (shell) { return { premises: terminalPremises(shell) }; });
    RC.buildingAccess.provide('airport.controlTower', function (shell) { return { premises: towerPremises(shell) }; });
    RC.buildingAccess.provide('buildings.airportHangar', function () { return { premises: hangarPremises() }; });
  }

  models.airportRooms = { turn: turn };
})();
