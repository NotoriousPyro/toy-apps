/* Real Car — js/world/street.js: what stands along the roads:
 * guardrails, sign gantries, road-closed barriers and streetlights. */
window.RC = window.RC || {};
RC.worldParts = RC.worldParts || {};
RC.worldParts.street = function (W) {
  'use strict';

  var canvasTexture = W.canvasTexture, needsPatch = W.needsPatch,
    patchHalf = W.patchHalf;

  function buildGuardrails() {
    if (!RC.models || !RC.models.street || !RC.models.street.guardrail) return;
    var G = RC.models.street.guardrail;
    /* east side x=408.5: continuous z=-570..570, face toward -X */
    var east = G(1140);
    east.position.set(408.5, 0, 0);
    east.rotation.y = -Math.PI / 2;
    W.root.add(east);
    /* west side x=391.5: face toward +X, gaps at the ramp merge zones
       (west side z in [-360,-240] and [240,360]) */
    var westSegs = [[-570, -360], [-240, 240], [360, 570]];
    for (var i = 0; i < westSegs.length; i++) {
      var z1 = westSegs[i][0], z2 = westSegs[i][1];
      var seg = G(z2 - z1);
      seg.position.set(391.5, 0, (z1 + z2) / 2);
      seg.rotation.y = Math.PI / 2;
      W.root.add(seg);
    }
  }

  function buildGantries() {
    if (!RC.models || !RC.models.street || !RC.models.street.gantry) return;
    /* z=-150 faces northbound (-Z) traffic: rotated PI so the boards
       face +Z; local signL lands on the driver's right (east) */
    var north = RC.models.street.gantry(['Fairview Farms 1 km', 'City Center 2 km']);
    north.position.set(400, 0, -150);
    north.rotation.y = Math.PI;
    W.root.add(north);
    /* z=+150 faces southbound (+Z) traffic at rotation 0; local signL
       (west) is the southbound driver's right */
    var south = RC.models.street.gantry(['Airport 1 km', 'Harbor 5 km']);
    south.position.set(400, 0, 150);
    W.root.add(south);
  }

  function buildBarriers() {
    /* "road closed" barriers across the highway carriageway at
       z=-570 and z=+570 */
    var signTex = canvasTexture(256, 64, function (g, w, h) {
      g.fillStyle = '#b03028';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#f0f0e8';
      g.lineWidth = 4;
      g.strokeRect(6, 6, w - 12, h - 12);
      g.fillStyle = '#f0f0e8';
      g.font = 'bold 34px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('ROAD CLOSED', w / 2, h / 2 + 2);
    });
    var postMat = new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.5, metalness: 0.5 });
    var beamMat = new THREE.MeshStandardMaterial({ color: 0xd8d8d8, roughness: 0.6 });
    var signMat = new THREE.MeshStandardMaterial({ roughness: 0.7 });
    if (signTex) signMat.map = signTex; else signMat.color = new THREE.Color(0xb03028);
    var zs = [-570, 570];
    for (var i = 0; i < zs.length; i++) {
      var g = new THREE.Group();
      g.name = 'road-closed-barrier';
      for (var s = -1; s <= 1; s += 2) {
        var post = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.3, 0.2), postMat);
        post.position.set(s * 7.5, 0.65, 0);
        post.castShadow = true;
        g.add(post);
      }
      var beam = new THREE.Mesh(new THREE.BoxGeometry(15.4, 0.3, 0.15), beamMat);
      beam.position.set(0, 1.15, 0);
      beam.castShadow = true;
      g.add(beam);
      var sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.5), signMat);
      sign.position.set(0, 2.1, 0.05);
      g.add(sign);
      g.position.set(400, 0, zs[i]);
      if (zs[i] > 0) g.rotation.y = Math.PI; /* face north (-Z) */
      W.root.add(g);
    }
  }

  /* true when (x,z) falls inside or beside an intersection box:
     street furniture must not stand on a crossing road's pavement */
  function nearIntersection(x, z) {
    for (var id in W.graph.nodes) {
      if (!needsPatch(id)) continue;
      var n = W.graph.nodes[id];
      var dx = x - n.x, dz = z - n.z;
      var r = patchHalf(id) + 4.5;
      if (dx * dx + dz * dz < r * r) return true;
    }
    return false;
  }

  /* Streetlights, batched the way the traffic-light heads are: one
     factory template stays detached and donates its three parts —
     merged statics, lamp lens, ground pool — to three InstancedMeshes;
     every pole is a matrix record packed per rendered frame with the
     same fog + 20 m distance rule and a per-part frustum test, so the
     whole set costs three draws instead of three per visible pole.
     The lens and pool keep their per-frame night poll, now once per
     batch instead of once per pole (one shared night state either
     way). Pole positions stay in group.userData.poles for measurement
     harnesses, since the poles are no longer scene objects. */
  var streetlightBatch = null;
  var VERGE = 9.8;   /* m from the highway's centre line to a pole; the rail is at 8.5 */

  function buildStreetlights() {
    if (!RC.models || !RC.models.street || !RC.models.street.streetlight) return;
    var template = RC.models.street.streetlight();
    template.updateMatrixWorld(true);
    var parts = {};
    template.children.forEach(function (mesh) {
      parts[mesh.name] = {
        geometry: mesh.geometry, material: mesh.material,
        matrix: mesh.matrixWorld.clone(),
        castShadow: mesh.castShadow, receiveShadow: mesh.receiveShadow,
        poll: mesh.onBeforeRender
      };
    });
    var records = [];
    function addPole(px, pz, prot) {
      var base = new THREE.Matrix4().makeRotationY(prot);
      base.setPosition(px, RC.roadProfile ? RC.roadProfile.groundAt(px, pz) : 0, pz);
      records.push({
        x: px, z: pz, arm: prot,
        static: base.clone().multiply(parts['streetlight-static'].matrix),
        lamp: base.clone().multiply(parts['streetlight-lamp'].matrix),
        pool: base.clone().multiply(parts['lampPool'].matrix)
      });
    }
    /* highway: a pair of poles every 60 m, each behind its guardrail with
       the arm over the road, so the centre lines stay clear; skip the
       interchange nodes (z=-300/+300, where the ramp arcs merge) and
       the barriers (z=+/-570) */
    for (var z = -540; z <= 540; z += 60) {
      if (z === -300 || z === 300) continue;
      /* keep clear of the sign gantries at z=-150/+150 so no pole
         visually pierces the signs */
      if (Math.abs(z + 150) < 35 || Math.abs(z - 150) < 35) continue;
      for (var s = 0; s < 2; s++) {
        addPole(s === 0 ? 400 - VERGE : 400 + VERGE, z, s === 0 ? 0 : Math.PI);
      }
    }
    /* city arterials: every 60 m, alternating sides, arm over the road */
    var arterials = [
      { fixed: -300, axis: 'x', from: -480, to: -120 },  /* Main St (z=-300) */
      { fixed: -300, axis: 'z', from: -480, to: -120 }   /* Central Ave (x=-300) */
    ];
    for (var a = 0; a < arterials.length; a++) {
      var art = arterials[a];
      var side = 1;
      for (var v = art.from; v <= art.to; v += 60) {
        var px, pz, prot;
        if (art.axis === 'x') {
          /* road runs along X at z=art.fixed; pole on the +/-Z sidewalk */
          px = v; pz = art.fixed + side * 9.5;
          /* arm (local +X) must point toward the road: -side * Z */
          prot = side > 0 ? Math.PI / 2 : -Math.PI / 2;
        } else {
          /* road runs along Z at x=art.fixed; pole on the +/-X sidewalk */
          px = art.fixed + side * 9.5; pz = v;
          prot = side > 0 ? Math.PI : 0;
        }
        if (nearIntersection(px, pz) || RC.models.serviceDrive && RC.models.serviceDrive.covers(px, pz, 0.3)) {
          side = -side;
          continue;
        }
        addPole(px, pz, prot);
        side = -side;
      }
    }
    streetlightBatch = makeStreetlightBatch(parts, records);
    if (streetlightBatch) W.root.add(streetlightBatch.group);
  }

  function makeStreetlightBatch(parts, records) {
    if (!records.length) return null;
    var group = new THREE.Group();
    group.name = 'streetlight-batches';
    group.userData.poles = records.map(function (r) { return { x: r.x, z: r.z }; });
    var all = [];
    function add(name, part) {
      var mesh = new THREE.InstancedMesh(part.geometry, part.material, records.length);
      mesh.name = name;
      mesh.castShadow = part.castShadow;
      mesh.receiveShadow = part.receiveShadow;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.visible = false;
      /* the instances change with the view: a sphere kept from the first
         shot would let later shots fly through the poles */
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
      mesh.userData.next = 0;
      /* the template's night poll, now fired once per batch render */
      if (part.poll) mesh.onBeforeRender = part.poll;
      group.add(mesh);
      all.push(mesh);
      return mesh;
    }
    return {
      group: group, records: records, all: all,
      static: add('streetlight-static', parts['streetlight-static']),
      lamp: add('streetlight-lamp', parts['streetlight-lamp']),
      pool: add('streetlight-pool', parts['lampPool']),
      frustum: new THREE.Frustum(), projection: new THREE.Matrix4(),
      worldMatrix: new THREE.Matrix4(), sphere: new THREE.Sphere()
    };
  }

  function streetPartVisible(batch, mesh, matrix) {
    var geometry = mesh.geometry;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    batch.worldMatrix.multiplyMatrices(batch.group.matrixWorld, matrix);
    batch.sphere.copy(geometry.boundingSphere).applyMatrix4(batch.worldMatrix);
    return batch.frustum.intersectsSphere(batch.sphere);
  }

  function pushStreetInstance(mesh, matrix) {
    var index = mesh.userData.next;
    mesh.setMatrixAt(index, matrix);
    mesh.userData.next = index + 1;
  }

  function updateStreetlightBatch(camera) {
    var batch = streetlightBatch;
    if (!batch || !camera) return;
    batch.group.updateWorldMatrix(true, false);
    camera.updateMatrixWorld();
    batch.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    batch.frustum.setFromProjectionMatrix(batch.projection);
    for (var i = 0; i < batch.all.length; i++) batch.all[i].userData.next = 0;
    var far = W.scene && W.scene.fog ? Math.min(W.scene.fog.far, 700) : 0;
    /* the near rule exists for the shadow pass: a pole just out of view
       still throws its shadow into it. With no shadow pass (weak mode)
       it would only draw poles main frustum-culls, so it stays off. */
    var shadowsOn = !!(RC.core && RC.core.renderer && RC.core.renderer.shadowMap &&
      RC.core.renderer.shadowMap.enabled);
    for (var r = 0; r < batch.records.length; r++) {
      var record = batch.records[r];
      var dx = record.x - camera.position.x, dz = record.z - camera.position.z;
      var near = shadowsOn && dx * dx + dz * dz < 60 * 60;
      if (typeof far === 'number' && far > 0) {
        var limit = far + 20;
        if (dx * dx + dz * dz >= limit * limit) continue;
      }
      /* the lens goes with its pole: a head never hangs there alone */
      if (near || streetPartVisible(batch, batch.static, record.static) ||
          streetPartVisible(batch, batch.lamp, record.lamp)) {
        pushStreetInstance(batch.static, record.static);
        pushStreetInstance(batch.lamp, record.lamp);
      }
      if (!record.down && streetPartVisible(batch, batch.pool, record.pool)) {
        pushStreetInstance(batch.pool, record.pool);
      }
    }
    for (var b = 0; b < batch.all.length; b++) {
      var mesh = batch.all[b];
      mesh.count = mesh.userData.next;
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  function lampExposure(x, z) {
    if (!streetlightBatch) return 0;
    var light = 0;
    var records = streetlightBatch.records;
    for (var i = 0; i < records.length; i++) {
      if (records[i].down) continue;
      // The ground pool's local X and Y axes span its 26 by 44 m ellipse.
      var m = records[i].pool.elements;
      var dx = x - m[12], dz = z - m[14];
      if (dx * dx + dz * dz >= 22 * 22) continue;
      var u = (dx * m[0] + dz * m[2]) / 13;
      var v = (dx * m[4] + dz * m[6]) / 22;
      light = Math.max(light, 1 - u * u - v * v);
    }
    return light;
  }

  /* knockdown.js: the pole standing at x, z goes over. Returns how to turn
     it about its base, or null. */
  function tipPole(x, z) {
    var batch = streetlightBatch;
    var r = batch && batch.records.find(function (p) {
      return !p.down && Math.hypot(p.x - x, p.z - z) < 0.6;
    });
    if (!r) return null;
    r.down = { static: r.static.clone(), lamp: r.lamp.clone() };
    standingPoles();
    var base = new THREE.Vector3(r.x, 0, r.z);
    function turnIt(q) {
      var m = new THREE.Matrix4().makeTranslation(base.x, 0, base.z)
        .multiply(new THREE.Matrix4().makeRotationFromQuaternion(q))
        .multiply(new THREE.Matrix4().makeTranslation(-base.x, 0, -base.z));
      r.static.copy(m).multiply(r.down.static);
      r.lamp.copy(m).multiply(r.down.lamp);
    }
    turnIt.arm = r.arm;
    return turnIt;
  }

  function standingPoles() {
    streetlightBatch.group.userData.poles = streetlightBatch.records.filter(function (r) {
      return !r.down;
    }).map(function (r) { return { x: r.x, z: r.z }; });
  }

  function standPoles() {
    if (!streetlightBatch) return;
    streetlightBatch.records.forEach(function (r) {
      if (!r.down) return;
      r.static.copy(r.down.static);
      r.lamp.copy(r.down.lamp);
      r.down = null;
    });
    standingPoles();
  }

  return {
    tipPole: tipPole,
    standPoles: standPoles,
    lampExposure: lampExposure,
    buildGuardrails: buildGuardrails,
    buildGantries: buildGantries,
    buildBarriers: buildBarriers,
    buildStreetlights: buildStreetlights,
    updateStreetlightBatch: updateStreetlightBatch
  };
};
