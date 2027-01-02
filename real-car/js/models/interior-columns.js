/* Real Car — js/models/interior-columns.js: the inner columns of the large
 * buildings, as they are seen and walked round. Where they stand, how they
 * bend and which are gone is building-damage.js's word (columns()); this
 * draws one section a storey, all of a building in one instanced mesh, drops
 * what breaks, keeps whoever walks out of what stands and tells the shared
 * collision (js/car.js) where the ground floor's stand.
 *
 * RC.interiorColumns = { add(body), update(), push(pos), solids(x, z, visit) }
 * add     a building with column lines, once it is set down
 * update  once a frame
 * push    moves a walker's next place out of any column there
 * solids  visits the footprint of every column on the ground floor near a
 *         place: { x, z, cos, sin, hx, hz, key, column: { body, index } } */
window.RC = window.RC || {};
RC.interiorColumns = (function () {
  'use strict';

  var WIDE = 0.45;          /* m, a side */
  var BODY = 0.28;          /* m, a walker's radius, as player.js has him */
  var BUMPER = 0.6;         /* m up a column: where it stands for what drives */
  var NEAR = 120;           /* m from the camera: further off none are looked at */
  var FINISH = { hospital: 0xd9d6cb, 'airport-terminal': 0x9a9ea3 };
  var built = [];

  function add(body) {
    var structure = body.userData.structure;
    if (!structure || !structure.columns || !FINISH[body.name] ||
        built.some(function (b) { return b.body === body; })) return;
    built.push({ body: body, mesh: null, sections: null, footprints: [], seen: null, scraps: [] });
  }

  function material(body) {
    return new THREE.MeshStandardMaterial({ color: FINISH[body.name], roughness: 0.8, metalness: 0.05,
      /* no sun reaches inside (as the terminal's fittings) */
      emissive: FINISH[body.name], emissiveIntensity: 0.22 });
  }

  function drop(b) {
    b.scraps.forEach(function (m) {
      if (m.parent) m.parent.remove(m);
      m.geometry.dispose();
    });
    b.scraps = [];
  }

  /* what is under a falling length: in the hospital the floor still there
     below it, else the ground */
  function floorUnder(body) {
    return function (x, z, y) {
      var floors = RC.hospitalFloors, under = 0;
      if (body.name !== 'hospital' || !floors) return under;
      var at = body.worldToLocal(new THREE.Vector3(x, y, z));
      floors.surfaces(at.x, at.z).forEach(function (s) { if (s <= at.y) under = Math.max(under, s); });
      return body.position.y + under;
    };
  }

  /* a section that has just gone comes down in two lengths */
  function release(b, s) {
    var half = s.a.distanceTo(s.b) / 2;
    [0.5, 1.5].forEach(function (n) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(WIDE, half * 0.9, WIDE), b.mesh.material);
      m.position.copy(s.a).lerp(s.b, n / 2);
      b.body.localToWorld(m.position);
      m.quaternion.copy(b.body.getWorldQuaternion(new THREE.Quaternion()));
      m.userData.weaponEffect = true;
      RC.core.scene.add(m);
      b.scraps.push(m);
      if (RC.structuralDebris) RC.structuralDebris.body(m, { v: new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5),
        w: new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5), floor: floorUnder(b.body) });
    });
  }

  function draw(b) {
    var sections = RC.buildingDamage.columns(b.body);
    if (!b.mesh) {
      b.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(WIDE, 1, WIDE), material(b.body), sections.length);
      b.mesh.name = 'interior-columns';
      b.mesh.frustumCulled = false;        /* its box is one column's */
      b.body.updateWorldMatrix(true, false);
      b.mesh.applyMatrix4(b.body.matrixWorld);
      RC.core.scene.add(b.mesh);
    }
    var place = new THREE.Object3D(), along = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    var broke = false;
    sections.forEach(function (s, i) {
      var was = b.sections && b.sections[i].standing;
      if (was && !s.standing) { release(b, b.sections[i]); broke = true; }
      along.subVectors(s.b, s.a);
      place.position.copy(s.a).addScaledVector(along, 0.5);
      place.quaternion.setFromUnitVectors(up, along.clone().normalize());
      place.scale.set(1, s.standing ? along.length() : 0, 1);
      if (!s.standing) place.scale.x = place.scale.z = 0;
      place.updateMatrix();
      b.mesh.setMatrixAt(i, place.matrix);
    });
    b.mesh.instanceMatrix.needsUpdate = true;
    b.mesh.boundingSphere = null;          /* a shot asks it first: measured anew */
    /* all up again: repaired */
    if (!broke && sections.every(function (s) { return s.standing; })) drop(b);
    b.sections = sections;
    b.footprints = footprints(b.body, sections);
  }

  /* upstairs ones are in nobody's way down here */
  function footprints(body, sections) {
    var turn = new THREE.Euler().setFromQuaternion(body.getWorldQuaternion(new THREE.Quaternion()), 'YXZ').y;
    var list = [];
    sections.forEach(function (s, i) {
      if (!s.standing || s.level) return;
      var at = body.localToWorld(s.a.clone().lerp(s.b, BUMPER / (s.b.y - s.a.y)));
      list.push({ x: at.x, z: at.z, cos: Math.cos(turn), sin: Math.sin(turn), hx: WIDE / 2, hz: WIDE / 2,
        key: 'column ' + body.id + ' ' + i, column: { body: body, index: i } });
    });
    return list;
  }

  /* moving: its frame is giving way, so it is drawn again though nothing broke */
  function refresh(b, moving) {
    var damage = RC.buildingDamage, now = damage.version() + '/' + damage.revision(b.body);
    if (now === b.seen && !moving) return;
    b.seen = now;
    draw(b);
  }

  function update() {
    var damage = RC.buildingDamage, camera = RC.camera && RC.camera.camera;
    if (!damage || !camera) return;
    built.forEach(function (b) {
      var near = camera.position.distanceTo(b.body.position) < NEAR;
      if (b.mesh) b.mesh.visible = near;
      if (near) refresh(b, damage.busy(b.body));
    });
  }

  function solids(x, z, visit) {
    built.forEach(function (b) {
      if (!b.sections || Math.abs(x - b.body.position.x) > 40 || Math.abs(z - b.body.position.z) > 40) return;
      refresh(b);          /* one broken this very step is gone at once */
      b.footprints.forEach(visit);
    });
  }

  function push(pos) {
    built.forEach(function (b) {
      if (!b.sections || Math.abs(pos.x - b.body.position.x) > 40 || Math.abs(pos.z - b.body.position.z) > 40) return;
      var at = b.body.worldToLocal(new THREE.Vector3(pos.x, pos.y || 0, pos.z)), moved = false;
      /* on the hospital's floors his pos.y may still be the street's */
      var floors = RC.hospitalFloors;
      if (b.body.name === 'hospital' && floors && floors.active) at.y = floors.height;
      var keep = WIDE / 2 + BODY;
      b.sections.forEach(function (s) {
        if (!s.standing || at.y < s.a.y - 0.5 || at.y >= s.b.y - 0.5) return;
        var dx = at.x - s.a.x, dz = at.z - s.a.z, d = Math.hypot(dx, dz);
        if (d >= keep) return;
        at.x = s.a.x + (d ? dx / d : 1) * keep;
        at.z = s.a.z + (d ? dz / d : 0) * keep;
        moved = true;
      });
      if (!moved) return;
      at.y = 0;
      b.body.localToWorld(at);
      pos.x = at.x;
      pos.z = at.z;
    });
  }

  return { add: add, update: update, push: push, solids: solids };
})();
