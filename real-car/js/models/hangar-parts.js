/* Real Car — js/models/hangar-parts.js: the hangar's steel — arched trusses
 * on posts along the side walls, with the roof sheets on them — which of it a
 * blow breaks and what then has nothing left to hold it. The members have the
 * shape of models/residential-parts.js's, so js/building-damage.js lets them
 * fall, and models/house-structure.js draws them.
 *
 * Wraps buildings.airportHangar (load after models/buildings.js): every hangar
 * gets its trusses, seen from inside under the barrel roof.
 *
 * RC.models.hangarParts.register() -> structure { members, byId }; a member is
 * id 't<truss>/<kind><panel>', 'post<truss>/<0|1>' or 'roof<bay>/<panel>'
 * .strike(structure, box, joules) -> { broke: [member], fell: [member] }
 * .cuts(members) -> the boxes of the barrel roof to open for the sheets among
 *   them
 * .draw(body, members)  shows these trusses and posts as what stands; all of
 *   them without members */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.hangarParts = (function () {
  'use strict';

  /* metres, in the hangar's frame, as models/buildings.js draws it */
  var EAVES = 7;                    /* also the centre of the barrel */
  var ROOF = 12.9;                  /* radius of the barrel */
  var SHEET = 12.85, TOP = 12.65, BOTTOM = 11.8;  /* radii: sheets and chords */
  var INNER = 0.99;                 /* of its size, the barrel seen from inside */
  var FOOT = 12.3;                  /* x of the posts */
  var TRUSSES = [-8.85, -4.5, 0, 4.5, 8.85];      /* z */
  var GABLE = 9.5;                  /* z: where the barrel ends */
  var PANELS = 8;                   /* of each arch */
  var CARRY = 2;                    /* panels a truss holds out from one post */
  var STEEL = 0x70777f, ROOFING = 0x8a9098, LAMPLIGHT = 0x34373b;
  /* J to break one */
  var HOLDS = { post: 400000, top: 200000, bottom: 200000, web: 80000, sheet: 120000 };
  var NAME = 'hangar-frame';

  function at(radius, k) {
    var a = Math.PI * (1 - k / PANELS);
    return [radius * Math.cos(a), EAVES + radius * Math.sin(a)];
  }

  /* a member from a to b, [x, y] each, `thick` across and z0..z1 deep */
  function member(id, kind, a, b, thick, z0, z1) {
    var half = thick / 2;
    return { id: id, kind: kind, a: a, b: b, thick: thick, colour: kind === 'sheet' ? ROOFING : STEEL,
      box: [Math.min(a[0], b[0]) - half, Math.max(a[0], b[0]) + half,
        Math.min(a[1], b[1]) - half, Math.max(a[1], b[1]) + half, z0, z1],
      harm: 0, gone: false };
  }

  function register() {
    var members = [], byId = {};
    function add(m, place) {
      Object.assign(m, place);
      members.push(m);
      byId[m.id] = m;
    }
    TRUSSES.forEach(function (z, t) {
      [-FOOT, FOOT].forEach(function (x, side) {
        add(member('post' + t + '/' + side, 'post', [x, 0], [x, EAVES], 0.24, z - 0.12, z + 0.12),
          { truss: t });
      });
      for (var k = 0; k < PANELS; k++) {
        [['top', at(TOP, k), at(TOP, k + 1), 0.18], ['bottom', at(BOTTOM, k), at(BOTTOM, k + 1), 0.18],
          ['web', at(BOTTOM, k), at(TOP, k + 1), 0.1]].forEach(function (p) {
          add(member('t' + t + '/' + p[0] + k, p[0], p[1], p[2], p[3], z - 0.08, z + 0.08),
            { truss: t, panel: k });
        });
      }
    });
    for (var bay = 0; bay + 1 < TRUSSES.length; bay++) {
      var z0 = bay ? TRUSSES[bay] : -GABLE, z1 = bay + 2 < TRUSSES.length ? TRUSSES[bay + 1] : GABLE;
      for (var k = 0; k < PANELS; k++) {
        add(member('roof' + bay + '/' + k, 'sheet', at(SHEET, k), at(SHEET, k + 1), 0.06, z0, z1),
          { bay: bay, panel: k });
      }
    }
    return { members: members, byId: byId };
  }

  /* which panels of truss t are still held: all of them while both posts
     stand and no chord is broken, else only a few out from each post */
  function held(structure, t) {
    var byId = structure.byId;
    function there(id) { return !byId[id].gone; }
    var passes = [], left = there('post' + t + '/0'), right = there('post' + t + '/1');
    for (var k = 0; k < PANELS; k++) {
      passes.push(there('t' + t + '/top' + k) && there('t' + t + '/bottom' + k));
    }
    var whole = left && right && passes.every(Boolean);
    return passes.map(function (p, k) {
      return whole ||
        left && k < CARRY && passes.slice(0, k).every(Boolean) ||
        right && k >= PANELS - CARRY && passes.slice(k + 1).every(Boolean);
    });
  }

  function overlaps(a, b) {
    return a[0] < b[1] && a[1] > b[0] && a[2] < b[3] && a[3] > b[2] && a[4] < b[5] && a[5] > b[4];
  }

  function strike(structure, box, joules) {
    var broke = [], fell = [];
    structure.members.forEach(function (m) {
      if (m.gone || !overlaps(m.box, box)) return;
      m.harm += joules;
      if (m.harm < HOLDS[m.kind]) return;
      m.gone = true;
      broke.push(m);
    });
    var trusses = TRUSSES.map(function (z, t) { return held(structure, t); });
    structure.members.forEach(function (m) {
      if (m.gone || m.kind === 'post') return;
      /* a sheet lies on the trusses at both its edges */
      if (m.kind === 'sheet' ? trusses[m.bay][m.panel] && trusses[m.bay + 1][m.panel] :
          trusses[m.truss][m.panel]) return;
      m.gone = true;
      fell.push(m);
    });
    return { broke: broke, fell: fell };
  }

  function cuts(members) {
    var reach = 0.3;                /* past the sheet, to the skin itself */
    return members.filter(function (m) { return m.kind === 'sheet'; }).map(function (m) {
      var b = m.box;
      return [b[0] - reach, b[1] + reach, Math.max(EAVES, b[2] - reach), b[3] + reach, b[4], b[5]];
    });
  }

  function draw(body, members) {
    var houses = RC.models.houseStructure;
    var mesh = body.children.find(function (o) { return o.name === NAME; });
    if (!mesh) return;
    members = members || register().members.filter(function (m) { return m.kind !== 'sheet'; });
    mesh.geometry.dispose();
    mesh.geometry = houses.draw(null, members);
  }

  /* The barrel and its ends are looked at from inside too: by a second skin
     just within, as one two-sided skin flickers once it is cut. Only the
     near model has it: nobody stands inside a distant one, and each skin is
     more to break. */
  function line(shell) {
    var roofs = [];
    (shell.isLOD ? shell.levels[0].object : shell).traverse(function (o) {
      var p = o.isMesh && o.geometry.parameters;
      if (p && (p.radiusTop === ROOF || p.radius === ROOF)) roofs.push(o);
    });
    roofs.forEach(function (o) {
      var cap = !o.geometry.parameters.openEnded, inner = o.clone();
      inner.material = o.material.clone();
      inner.material.side = THREE.BackSide;
      inner.material.emissive.set(LAMPLIGHT);   /* the sun does not reach it */
      if (cap) {
        o.material = o.material.clone();
        o.material.side = THREE.FrontSide;
        inner.position.z -= Math.sign(inner.position.z) * ROOF * (1 - INNER);
      } else inner.scale.set(INNER, 1, INNER);
      o.parent.add(inner);
    });
  }

  function frame(shell) {
    var houses = RC.models.houseStructure;
    if (!houses) return;
    var mesh = new THREE.Mesh(new THREE.BufferGeometry(), houses.material());
    mesh.name = NAME;
    mesh.userData.ruin = true;      /* drawn member by member: never cut */
    shell.add(mesh);
    line(shell);
    draw(shell);
  }

  var buildings = RC.models.buildings;
  if (buildings && buildings.airportHangar) {
    var build = buildings.airportHangar;
    buildings.airportHangar = function () {
      var shell = build.apply(this, arguments);
      frame(shell);
      return shell;
    };
  }

  return { NAME: NAME, CROWN: EAVES + ROOF, register: register, strike: strike, cuts: cuts, draw: draw };
})();
