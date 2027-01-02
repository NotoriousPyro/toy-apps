/* Real Car — js/models/blast-members.js: what a wide blast does to a house's
 * frame. A close blast (building-damage.js blastWreck) sends single studs and
 * boards flying, at most LOOSE to a blow; a wide one — the warhead's wave,
 * house after house — would draw thousands of them, so it used to break
 * nothing at all. This is the wide response: the members and joints in the
 * struck box break all the same, the matching collision is cut and the
 * sections that lose their support give way, while the debris goes as one
 * grouped piece a side and floor, the floors and roof sections that give way
 * likewise, within one live bound across all houses.
 * building-damage.js reads where the blast lands (its blastHits) and passes
 * it in; only what the wide blast does with the frame lives here.
 *
 * RC.models.blastMembers = { blast(f, s, hit, push, hooks) }
 *   f      the house's frame, as building-damage.js keeps it
 *   s      its registered members (models/residential-parts.js)
 *   hit    { box, load, nx, nz, struck }, one of building-damage.js blastHits
 *   push   the world velocity the debris leaves at, m/s
 *   hooks  from building-damage.js:
 *          wall      m, half a standing wall's thickness (how deep a notch cuts)
 *          floors(f, gather) give the upper floors whose wall was lost
 *          roofs(f, push, gather)  give the roof sections that lost their
 *                    eaves wall; both hand their debris to gather as
 *                    { id, geo }
 *          standing(f, m)  whether a member still stands in its bay
 *          floor(f, x, z, y)  the floor or ground under a falling piece
 * The frame breaks the same in Reduced and Full — structural-debris.js does
 * the further grouping where physics detail is reduced. The frame still
 * breaks when the drawing waits: only the pieces are bounded.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.blastMembers = (function () {
  'use strict';

  var MOST = 24;                /* grouped pieces in the air over all houses */
  var flying = [];              /* { object, flight } not down and settled yet */

  function live() {
    flying = flying.filter(function (p) {
      return p.object.parent && !(p.flight && p.flight.asleep);
    });
    return flying.length;
  }

  /* one grouped piece of what broke; what only lost its support falls
     without the blast's push, as a close hit's fell members do */
  function piece(f, geo, ids, push, i, hooks) {
    var body = f.body;
    geo.computeBoundingBox();
    var at = geo.boundingBox.getCenter(new THREE.Vector3());
    geo.translate(-at.x, -at.y, -at.z);
    var mesh = new THREE.Mesh(geo, RC.models.houseStructure.material()), group = new THREE.Group();
    mesh.castShadow = true;
    group.add(mesh);
    group.name = 'members';
    group.userData.id = ids[0];
    group.userData.members = ids;
    group.userData.high = true;        /* nothing to stand on while it flies */
    group.position.copy(body.localToWorld(at));
    body.getWorldQuaternion(group.quaternion);
    RC.core.scene.add(group);
    f.pieces.push(group);
    var flight = null;
    if (RC.structuralDebris) {
      /* each a little its own way, the same in every game */
      var odd = function (n) { var v = Math.sin((i + 1) * n) * 43758.5453; return v - Math.floor(v) - 0.5; };
      var v = push ? push.clone().multiplyScalar(1 + odd(12.9898)) : new THREE.Vector3();
      v.x += odd(78.233); v.y += push ? 1 + odd(3.17) : 0; v.z += odd(39.42);
      flight = RC.structuralDebris.body(group, { v: v,
        w: new THREE.Vector3(odd(5.1) * 6, odd(9.7) * 4, odd(2.3) * 6),
        floor: function (x, z, y) { return hooks.floor(f, x, z, y); } });
      (f.loose || (f.loose = [])).push(flight);
    }
    flying.push({ object: group, flight: flight });
  }

  /* several debris geometries as one, freeing them */
  function join(geos) {
    var joined = new THREE.BufferGeometry();
    ['position', 'normal', 'color'].forEach(function (name) {
      var values = [];
      geos.forEach(function (g) {
        var array = g.attributes[name].array;
        for (var i = 0; i < array.length; i++) values.push(array[i]);
      });
      joined.setAttribute(name, new THREE.Float32BufferAttribute(values, 3));
    });
    geos.forEach(function (g) { g.dispose(); });
    return joined;
  }

  /* the floors or roof sections that gave way, one piece a side */
  function sections(f, list, push, hooks) {
    var sides = {};
    list.forEach(function (l) {
      var side = l.id.split('/')[0];
      (sides[side] || (sides[side] = [])).push(l);
    });
    Object.keys(sides).forEach(function (side, i) {
      var own = sides[side];
      if (live() >= MOST) { own.forEach(function (l) { l.geo.dispose(); }); return; }
      piece(f, join(own.map(function (l) { return l.geo; })),
        own.map(function (l) { return l.id; }), push, i, hooks);
    });
  }

  /* The wide blast's member response, where building-damage.js reads the
     blast lands (hit). The supports break as a close hit's would; only the
     debris is grouped and bounded. */
  function blast(f, s, hit, push, hooks) {
    if (!hit || !s) return;
    var result = RC.models.residentialParts.strike(s, hit.box, hit.load, hit.struck);
    (f.exposed || (f.exposed = [])).push(hit.box);
    f.notches = f.notches || [];        /* the floors and roofs below cut it */
    /* one piece a side and floor, heavy members and boards together; a piece
       with broken members in it leaves with the blast's push, one of only
       what lost its support falls as a close hit's fell members do */
    var groups = {};
    function add(m, pushed) {
      if (!hooks.standing(f, m)) return;
      var key = m.id.slice(0, m.id.lastIndexOf('/'));
      var g = groups[key] || (groups[key] = { members: [], pushed: false });
      g.members.push(m);
      if (pushed) g.pushed = true;
    }
    result.broke.forEach(function (m) { add(m, true); });
    result.fell.forEach(function (m) { add(m, false); });
    Object.keys(groups).forEach(function (key, i) {
      var g = groups[key];
      if (live() >= MOST) return;    /* the frame breaks; only the drawing waits */
      piece(f, RC.models.houseStructure.draw(s, g.members),
        g.members.map(function (m) { return m.id; }), g.pushed ? push : null, i, hooks);
    });
    var floors = [], roofs = [];
    hooks.floors(f, floors);
    sections(f, floors, null, hooks);
    hooks.roofs(f, push, roofs);
    sections(f, roofs, push, hooks);
    /* the skin goes from what fell, side by side of the house */
    var fallen = {};
    result.fell.forEach(function (m) {
      if (m.kind === 'board') return;
      var side = m.id.split('/')[0], b = fallen[side];
      if (!b) fallen[side] = m.box.slice();
      else for (var k = 0; k < 6; k++) b[k] = (k % 2 ? Math.max : Math.min)(b[k], m.box[k]);
    });
    Object.keys(fallen).forEach(function (side) {
      var b = fallen[side], thin = b[1] - b[0] < b[5] - b[4] ? 0 : 4;
      b[thin] -= hooks.wall; b[thin + 1] += hooks.wall;
      f.notches.push(b);
      f.exposed.push(b);
    });
  }

  return { blast: blast };
})();
