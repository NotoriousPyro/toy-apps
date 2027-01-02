/* Real Car — js/world/placement.js: everything that is placed on the
 * ground: buildings and props from RC.data.placements, parked cars,
 * airport, railway, driveways, paths, crossings and manholes. */
window.RC = window.RC || {};
RC.worldParts = RC.worldParts || {};
RC.worldParts.placement = function (W) {
  'use strict';

  var LANE_OFFSET = W.LANE_OFFSET, cullables = W.cullables, hash01 = W.hash01,
    mergeStaticGeos = W.mergeStaticGeos, nearestRoad = W.nearestRoad,
    patchHalf = W.patchHalf, widthOf = W.widthOf;

  var placedByPoi = {};
  var placedHouses = [];

  /* Deterministic hash -> [0,1) for placement jitter (manholes). */
  function edgeHash(n) {
    var h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b) | 0;
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) | 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  /* Bake many small decal groups into one mesh (position, normal,
     color; world transform applied) so a hundred small paint markings
     or covers cost a single draw call. Returns null when empty. */
  function mergeDecalMeshes(groups, matParams, name) {
    var pos = [], nrm = [], col = [], uvs = [];
    var v = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3();
    var any = false;
    groups.forEach(function (g) {
      g.updateMatrixWorld(true);
      g.traverse(function (o) {
        if (!o.isMesh || !o.geometry) return;
        var p = o.geometry.attributes.position;
        if (!p) return;
        any = true;
        var no = o.geometry.attributes.normal;
        var co = o.geometry.attributes.color;
        nm.getNormalMatrix(o.matrixWorld);
        var idx = o.geometry.index;
        var count = idx ? idx.count : p.count;
        for (var i = 0; i < count; i++) {
          var vi = idx ? idx.getX(i) : i;
          v.fromBufferAttribute(p, vi).applyMatrix4(o.matrixWorld);
          pos.push(v.x, v.y, v.z);
          if (no) {
            n.fromBufferAttribute(no, vi).applyMatrix3(nm).normalize();
            nrm.push(n.x, n.y, n.z);
          } else {
            nrm.push(0, 1, 0);
          }
          if (co) col.push(co.getX(vi), co.getY(vi), co.getZ(vi));
          else col.push(1, 1, 1);
          var uo = o.geometry.attributes.uv;
          if (uo) uvs.push(uo.getX(vi), uo.getY(vi));
          else uvs.push(0, 0);
        }
      });
    });
    if (!any) return null;
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    if (uvs.length) geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    var params = matParams || {};
    params.vertexColors = true;
    var m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial(params));
    m.name = name;
    m.receiveShadow = true;
    return m;
  }

  /* Dispose the source groups of a mergeDecalMeshes bake. */
  function disposeGroups(groups) {
    groups.forEach(function (g) {
      if (g.parent) g.parent.remove(g);
      g.traverse(function (o) {
        if (o.isMesh) {
          o.geometry.dispose();
          if (o.material) o.material.dispose();
        }
      });
    });
  }

  /* Placement check: no tree may stand on
     paved paths, sidewalks or roads — trunk OR crown. Returns true
     when the position is on or too close to a paved surface. Checks
     the road graph via nearestRoad (centerline distance vs class
     half-width + 3 m sidewalk + 2.5 m crown margin) and the two
     park-path decals (hardcoded in buildGuardedExtras: 84 m x 3 m
     crossing at (-450,-150); margin is path half-width 1.5 + crown
     radius 2.1 rounded up to 2.5). */
  function treeOnPaved(x, z) {
    var near = nearestRoad({ x: x, z: z });
    if (near && near.dist < Infinity) {
      var widths = (RC.roads && RC.roads.widths) || {};
      var half = (widths[near['class']] || 12) / 2;
      var sidewalk = near['class'] === 'ramp' ? 0 : 3; /* ramps have none */
      if (near.dist < half + sidewalk + 2.5) return true;
    }
    var PATH_HALF = 1.5 + 2.5; /* path half-width + crown margin */
    /* Path along X at z=-150, x in [-492, -408] */
    if (x >= -492 && x <= -408 && Math.abs(z + 150) < PATH_HALF) return true;
    /* Path along Z at x=-450, z in [-192, -108] */
    if (z >= -192 && z <= -108 && Math.abs(x + 450) < PATH_HALF) return true;
    return false;
  }

  var vergeBatches = [];

  /* The ramps' centre lines by the squares of the map they cross: there
     are thousands of short ones, and every tuft of the verges asks. */
  var SQUARE = 20, ramps = null;
  function squares(x0, x1, z0, z1, fn) {
    for (var i = Math.floor(x0 / SQUARE); i <= Math.floor(x1 / SQUARE); i++) {
      for (var j = Math.floor(z0 / SQUARE); j <= Math.floor(z1 / SQUARE); j++) fn(i + ',' + j);
    }
  }
  function rampSquares() {
    var found = new Map();
    W.roadSegments.forEach(function (s) {
      if (s.cls !== 'ramp') return;
      squares(Math.min(s.ax, s.bx), Math.max(s.ax, s.bx), Math.min(s.az, s.bz), Math.max(s.az, s.bz), function (key) {
        if (!found.has(key)) found.set(key, []);
        found.get(key).push(s);
      });
    });
    return found;
  }

  /* True where something reaching this far from (x, z) hangs over a
     ramp. The verges follow the country roads, and a ramp curves away
     across them; the road nearest to such a spot is still the country one. */
  function overRamp(x, z, reach) {
    var clear = ((RC.roads && RC.roads.widths && RC.roads.widths.ramp) || 6) / 2 + reach;
    var over = false;
    ramps = ramps || rampSquares();
    squares(x - clear, x + clear, z - clear, z + clear, function (key) {
      over = over || (ramps.get(key) || []).some(function (s) {
        var dx = s.bx - s.ax, dz = s.bz - s.az;
        var t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)));
        return Math.hypot(x - s.ax - dx * t, z - s.az - dz * t) < clear;
      });
    });
    return over;
  }

  function vergeJobs() {
    var M = RC.models, bushes = [], grass = [];
    /* Leave room to turn into the clinic, garage, dealer, farms and airport. */
    function access(x, z) {
      var lots = RC.cityLots && RC.cityLots.suburb;   /* no planting on its plots */
      if (lots && x > lots.x0 - 3 && x < lots.x1 + 3 && z > lots.z0 - 3 && z < lots.z1 + 3) return true;
      return (Math.abs(x - 100) < 20 && (Math.abs(z + 450) < 9 ||
        Math.abs(z + 430) < 9 || (x < 100 && Math.abs(z + 468) < 12))) ||
        (x > -300 && x < -240 && z > -94 && z < -8) ||       /* dealer and garage */
        (Math.abs(x - 250) < 9 && (Math.abs(z - 100) < 20 || Math.abs(z - 300) < 20)) ||
        (Math.abs(x + 150) < 9 && Math.abs(z - 300) < 20) ||
        (Math.abs(x) < 20 && z > 397) ||
        (x < -300 && Math.abs(z - 250) < 9) ||               /* the old army track */
        (!!M.serviceDrive && M.serviceDrive.covers(x, z, 0.5));
    }

    function nearGrove(x, z) {
      return RC.data.placements.some(function (p) {
        return p.model === 'nature.tree' && Math.hypot(p.x - x, p.z - z) < 10;
      });
    }

    /* Follow each bank independently. Leave the sight triangles at
       junctions open and let patches of scrub alternate with open meadow. */
    function bank(e, index) {
      if (e.class !== 'country') return;
      var a = W.graph.nodes[e.a], b = W.graph.nodes[e.b];
      var len = Math.hypot(b.x - a.x, b.z - a.z);
      var dx = (b.x - a.x) / len, dz = (b.z - a.z) / len;
      [-1, 1].forEach(function (side) {
        var seed = index * 2000 + side * 500, lastTree = -Infinity;
        function random() { return edgeHash(seed++); }
        var nx = -dz * side, nz = dx * side;
        if (!RC.core.weak) {
          M.vergeGrass.along(a.x + dx * 9 + nx * 5.6, a.z + dz * 9 + nz * 5.6,
            b.x - dx * 9 + nx * 5.6, b.z - dz * 9 + nz * 5.6).forEach(function (p) {
            if (!access(p.x, p.z) && !overRamp(p.x, p.z, 0.6)) grass.push(p);
          });
        }
        for (var t = 18 + random() * 12; t < len - 17; t += 8 + random() * 24) {
          var treeSite = random() < 0.16;
          var offset = (treeSite ? 10 : 8) + random() * 7;
          var x = a.x + dx * t + nx * offset, z = a.z + dz * t + nz * offset;
          if (access(x, z) || Math.abs(x + 306) < 5 && Math.abs(z - 262) < 5 ||
              Math.abs(x + 262) < 5 && Math.abs(z - 306) < 5) continue;
          /* The eastern farm fence is only ten metres from the centreline. */
          if (x > 106 && x < 120 && z < -375 && z > -485) continue;
          if (treeSite && t - lastTree > 16 && Math.abs(x - 105.5) > 7 &&
              !treeOnPaved(x, z) && !overRamp(x, z, 2.5) && !nearGrove(x, z)) {
            lastTree = t;
            var tree = M.trees.node(Math.floor(random() * 3), x, z);
            tree.position.set(x, 0, z);
            W.root.add(tree);
            RC.sceneryQuality.add(tree, true);
            cullables.push({ obj: tree, x: x, z: z, reach: 6 });
          } else {
            /* as wide as the largest shrub the batch may pick */
            var spread = M.countryBush.REACH * 1.3;
            if (!overRamp(x, z, spread)) bushes.push({ x: x, z: z });
            var stagger = 3 * edgeHash(seed + 713);
            var next = { x: x + dx * 3 + nx * stagger, z: z + dz * 3 + nz * stagger };
            if (random() < 0.4 && !access(next.x, next.z) && !overRamp(next.x, next.z, spread)) {
              bushes.push(next);
            }
          }
        }
      });
    }
    function finish() {
      if (M.armyBunker) bushes = bushes.concat(M.armyBunker.scrub());
      vergeBatches.push(M.countryBush.batch(bushes));
      if (grass.length) vergeBatches.push(M.vergeGrass.batch(grass));
      vergeBatches.forEach(function (batch) { W.root.add(batch.group); });

      /* Carry the north-south line beyond both ends of the road. Stagger
         the spans past the farm gate. */
      var pole = M.countryPole(), run = [];
      for (var z = -590; z <= 610; z += 40) {
        var shift = z === -430 ? 10 : z === -470 || z === -390 ? 5 : 0;
        run.push(new THREE.Matrix4().makeTranslation(105.5, 0, z + shift));
      }
      var poles = new THREE.InstancedMesh(pole.geometry, pole.material, run.length);
      /* Reuse the streetlight batch footprint format for car collisions. */
      poles.name = 'streetlight-batches';
      poles.userData.poles = run.map(function (matrix, i) {
        poles.setMatrixAt(i, matrix);
        return { x: matrix.elements[12], z: matrix.elements[14] };
      });
      poles.castShadow = poles.receiveShadow = true;
      W.root.add(poles, M.countryWires(run));

      /* Both approaches to the unbranched southwest bend. */
      var left = M.bendSign('left'), right = M.bendSign('right');
      left.position.set(-306, 0, 262);
      right.position.set(-262, 0, 306);
      right.rotation.y = -Math.PI / 2;
      W.root.add(left, right);
    }
    return W.graph.edges.map(function (e, index) {
      return function () { bank(e, index); };
    }).concat([finish]);
  }

  function place(p) {
    /* Tree placement check: drop trees on paved paths/roads. */
    if (p.model === 'nature.tree' && treeOnPaved(p.x, p.z)) return;
    var obj = RC.buildingPlacements.create(p);
    if (!obj) return;
    var isBuilding = p.model.indexOf('buildings.') === 0;
    /* record POI buildings for the driveway derivation below;
       marker rings share the poi key and come later in the list */
    if (p.poi && isBuilding && !placedByPoi[p.poi]) placedByPoi[p.poi] = obj;
    /* the estate lays its own paths, to a lane the road graph lacks */
    if (p.model === 'buildings.house' && !p.poi && p.worn === undefined && obj.userData.size) {
      placedHouses.push({ x: p.x, z: p.z, rotY: p.rotationY || 0, size: obj.userData.size });
    }
    W.root.add(obj);
    if (RC.buildingDamage) RC.buildingDamage.prepare(obj);
    if (RC.interiorColumns) RC.interiorColumns.add(obj);
    if (isBuilding) {
      RC.sceneryQuality.add(obj, false);
      RC.blockBatches.add(obj);
      RC.lotResources.add(obj);
    }
    if (p.model === 'nature.tree') RC.sceneryQuality.add(obj, true);
    if (p.model === 'buildings.home') {
      /* the front path ends at the door, not at the middle of the house */
      placedHouses.push({ x: p.x, z: p.z, rotY: p.rotationY || 0, size: obj.userData.size,
        door: obj.userData.plan.front.x });
    }
    RC.buildingPlacements.register(p, obj);
    if (obj.userData.outbuilding) RC.models.outbuildings.place(W.root, obj.userData.outbuilding, obj);
  }

  /* a piece of ground, and the doors of the sheds drawn with it */
  function withSheds(ground) {
    W.root.add(ground);
    ground.userData.sheds.forEach(function (s) { RC.models.outbuildings.place(W.root, s); });
  }

  function each(jobs, list, fn) {
    list.forEach(function (item) { jobs.push(function () { fn(item); }); });
  }

  /* Returns the work of js/world/placement-work.js: nothing is placed until
     it is run. */
  function buildPlacements() {
    var jobs = W.graph ? vergeJobs() : [];
    if (RC.models) {
      each(jobs, (RC.data && RC.data.placements) || [], place);
      jobs.push(function () {
        if (RC.outerSuburb && RC.models.outerSuburb) withSheds(RC.models.outerSuburb.grounds(RC.outerSuburb));
      });
      jobs.push(function () { if (RC.outerSuburbYards) withSheds(RC.outerSuburbYards.build()); });
      if (RC.cityLots && RC.models.houseGardens) jobs.push.apply(jobs, gardenJobs());
    }
    return RC.placementWork.run(jobs);
  }

  var parkedBatchParts = [];

  function parkedMaterialKey(mesh) {
    var m = mesh.material;
    return [m.type, m.map ? m.map.uuid : '-', m.color ? m.color.getHexString() : '-',
      m.emissive ? m.emissive.getHexString() : '-', m.emissiveIntensity,
      m.roughness, m.metalness, m.side, m.transparent, m.opacity,
      mesh.castShadow, mesh.receiveShadow, mesh.renderOrder].join('|');
  }

  /* Merge repeated static material groups while preserving the root's
     collision metadata. Each root keeps its own shadow mesh for driving;
     the shared batch and the root copy are switched in the frame tick. */
  /* The town's gardens, clear of the places, trees and parked cars; the
     four houses of frontGarden() keep theirs. */
  function gardenJobs() {
    var data = RC.data, keep, homes, fences;
    function list() {
    keep = RC.cityLots.spots();
    function around(p, r) { keep.push({ x0: p.x - r, x1: p.x + r, z0: p.z - r, z1: p.z + r }); }
    (data.parkedCars || []).forEach(function (p) { around(p, 2.6); });
    data.placements.forEach(function (p) { if (p.model === 'nature.tree') around(p, 1.8); });
    [[-472.5, -226.5], [-428.5, -225.5], [-374.5, -226.5], [-371.5, -175.5]].forEach(function (h) {
      keep.push({ x0: h[0] - 9, x1: h[0] + 9, z0: h[1] < -200 ? h[1] : h[1] - 14, z1: h[1] < -200 ? h[1] + 20 : h[1] });
    });
    /* where a fence or wall already stands, no hedge is wanted */
    var runs = RC.gardenBoundaries ? RC.gardenBoundaries.layout.pieces : [];
    fences = runs.map(function (p) {
      var x = Math.abs(p.dx) * p.length / 2 + 0.2, z = Math.abs(p.dz) * p.length / 2 + 0.2;
      return { x0: p.x - x, x1: p.x + x, z0: p.z - z, z1: p.z + z };
    });
    /* a business has paving, not a garden, and nobody plants against it */
    homes = RC.cityLots.parcels.filter(function (p) { return p.kind !== 'frontage'; });
    RC.cityLots.parcels.forEach(function (p) {
      if (p.kind === 'frontage') keep.push(p.bounds);
    });
    }
    /* before the gardens, which then keep off them */
    function pools() {
      if (!RC.gardenPools) return;
      RC.gardenPools.build(homes, keep).forEach(function (p) { W.root.add(p); });
      RC.gardenPools.sites.forEach(function (s) { keep.push(s.rect); });
    }
    function gardens() {
      RC.models.houseGardens.build(homes, keep, fences).forEach(function (g) {
        withSheds(g);
      });
    }
    return [list, pools, gardens];
  }

  function mergeParkedCar(car, shadowItems) {
    car.updateMatrixWorld(true);
    var invCar = new THREE.Matrix4().copy(car.matrixWorld).invert();
    var invRoot = new THREE.Matrix4().copy(W.root.matrixWorld).invert();
    var groups = {}, order = [], shadowMeshes = [];
    car.traverse(function (o) {
      if (!o.isMesh || o.name === 'cabin-crew') return;   /* nobody in it yet */
      if (o.name === 'contact-shadow') {
        shadowMeshes.push(o);
        shadowItems.push({
          geo: o.geometry.clone(),
          matrix: new THREE.Matrix4().multiplyMatrices(invRoot, o.matrixWorld),
          material: o.material.clone(), car: car, own: o,
          renderOrder: o.renderOrder,
          castShadow: o.castShadow, receiveShadow: o.receiveShadow
        });
        return;
      }
      var key = parkedMaterialKey(o);
      if (!groups[key]) { groups[key] = []; order.push(key); }
      groups[key].push(o);
    });
    var parts = [], mergedMeshes = [];
    order.forEach(function (key) {
      var meshes = groups[key];
      if (meshes.length < 2) return;
      var items = meshes.map(function (o) {
        return { geo: o.geometry,
          matrix: new THREE.Matrix4().multiplyMatrices(invCar, o.matrixWorld) };
      });
      var first = meshes[0];
      var part = new THREE.Mesh(mergeStaticGeos(items), first.material);
      part.name = 'parked-static-' + parts.length;
      part.castShadow = first.castShadow;
      part.receiveShadow = first.receiveShadow;
      part.renderOrder = first.renderOrder;
      parts.push(part);
      mergedMeshes.push.apply(mergedMeshes, meshes);
      for (var i = 1; i < meshes.length; i++) {
        if (meshes[i].material !== first.material) meshes[i].material.dispose();
      }
    });
    var homes = mergedMeshes.map(function (o) { return o.parent; });
    mergedMeshes.forEach(function (o) { if (o.parent) o.parent.remove(o); });
    shadowMeshes.forEach(function (o) { o.visible = false; });
    parts.forEach(function (part) { car.add(part); });
    /* a knock needs the model's own meshes back, to fold and to lose panels */
    car.userData.unmerge = function () {
      delete car.userData.unmerge;
      mergedMeshes.forEach(function (o, i) { homes[i].add(o); });
      parts.forEach(function (part) {
        /* wherever it is by now: the far-car twin moves the parts down */
        part.removeFromParent();
        part.geometry.dispose();
      });
    };
  }

  /* Keep the emissive mesh under its root for driving, and put a cloned
     copy in the shared parked batch. Body paint stays a separate material. */
  function batchParkedTaillights(car, items) {
    car.updateMatrixWorld(true);
    var invRoot = new THREE.Matrix4().copy(W.root.matrixWorld).invert();
    var meshes = [];
    car.traverse(function (o) {
      if (!o.isMesh || o.name !== 'taillight') return;
      meshes.push(o);
      items.push({
        geo: o.geometry.clone(),
        matrix: new THREE.Matrix4().multiplyMatrices(invRoot, o.matrixWorld),
        material: o.material.clone(), car: car, own: o,
        renderOrder: o.renderOrder,
        castShadow: o.castShadow, receiveShadow: o.receiveShadow
      });
    });
    meshes.forEach(function (o) { o.visible = false; });
  }

  function buildParkedBatches(items, name) {
    var groups = {}, order = [];
    items.forEach(function (item) {
      var key = parkedMaterialKey(item);
      if (!groups[key]) { groups[key] = []; order.push(key); }
      groups[key].push(item);
    });
    order.forEach(function (key, index) {
      var group = groups[key], first = group[0];
      var geo = mergeStaticGeos(group);
      var mesh = new THREE.Mesh(geo, first.material);
      mesh.name = name + (index ? '-' + index : '');
      mesh.renderOrder = first.renderOrder;
      mesh.castShadow = first.castShadow;
      mesh.receiveShadow = first.receiveShadow;
      (geo.userData.parkedRanges || []).forEach(function (range) {
        parkedBatchParts.push({ car: range.car, own: range.own, mesh: mesh,
          start: range.start, count: range.count, indices: range.indices,
          inWorld: true });
      });
      for (var i = 1; i < group.length; i++) {
        if (group[i].material !== first.material) group[i].material.dispose();
      }
      W.root.add(mesh);
    });
  }

  /* The world tick refreshes placement batches here before rendering. */
  function updateParkedBatchParts() {
    var camera = RC.camera && RC.camera.camera;
    if (camera) vergeBatches.forEach(function (batch) { batch.update(camera); });
    for (var i = 0; i < parkedBatchParts.length; i++) {
      var part = parkedBatchParts[i];
      var inWorld = part.car.parent === W.root;
      if (inWorld === part.inWorld) continue;
      var index = part.mesh.geometry.index;
      if (inWorld) index.array.set(part.indices, part.start);
      else index.array.fill(0, part.start, part.start + part.count);
      index.needsUpdate = true;
      part.own.visible = !inWorld;
      part.inWorld = inWorld;
    }
  }

  /* built level; settleParked() leans them and joins shadows and lamps */
  var parkedCars = [], shadowItems = [], taillightItems = [];

  function settleParked() {
    var invRoot = new THREE.Matrix4();
    parkedCars.forEach(function (car) {
      if (RC.parkedGround) RC.parkedGround.pose(car);
      car.updateMatrixWorld(true);
    });
    invRoot.copy(W.root.matrixWorld).invert();
    shadowItems.concat(taillightItems).forEach(function (item) {
      item.matrix.multiplyMatrices(invRoot, item.own.matrixWorld);
    });
    buildParkedBatches(shadowItems, 'parked-car-contact-shadows');
    buildParkedBatches(taillightItems, 'parked-car-taillights');
    W.root.children.forEach(function (o) {
      if (/^parked-car-/.test(o.name)) o.userData.profileShaped = true;
    });
    parkedCars = [];
    shadowItems = [];
    taillightItems = [];
  }

  function stand(car) {
    car.userData.profileShaped = true;    /* RC.roadMesh.drape leaves it be */
    parkedCars.push(car);
    W.root.add(car);
    mergeParkedCar(car, shadowItems);
    batchParkedTaillights(car, taillightItems);
  }

  function park(p) {
    if (W.startPos) {
      var sdx = p.x - W.startPos.x, sdz = p.z - W.startPos.z;
      if (sdx * sdx + sdz * sdz < 144) return; /* keep the start clear */
    }
    var parts = String(p.model || 'vehicles.sedan').split('.');
    var coll = RC.models[parts[0]];
    var fn = coll && coll[parts[1]];
    if (typeof fn !== 'function') return;
    var obj = p.variant !== undefined ? fn(p.variant) : fn();
    if (!obj) return;
    obj.position.set(p.x, 0, p.z);
    obj.rotation.y = p.rotationY || 0;
    stand(obj);
  }

  function buildParkedCars() {
    var jobs = [];
    if (!RC.models || !RC.models.vehicles) return RC.placementWork.run(jobs);
    W.root.updateMatrixWorld(true);
    /* Pinned spawn list (pure data, also read by the police module for
       the car-theft trigger): place exactly these when present. */
    var list = RC.data && RC.data.parkedCars;
    if (list && list.length) {
      each(jobs, list, park);
      return RC.placementWork.run(jobs);
    }
    /* Fallback when the data file is not loaded: derive 2 cars per
       street-edge side in the parking lane (offset +/-4.75). */
    var palette = [0x4f86c6, 0xb8443a, 0x3f7a4f, 0xd8d8d8, 0x2e2e34, 0xc9a227, 0x7a4f9e];
    var edges = W.graph.edges;
    for (var i = 0; i < edges.length; i++) {
      var e = edges[i];
      if (e.class !== 'street') continue; /* parking lanes: street only */
      var a = W.graph.nodes[e.a], b = W.graph.nodes[e.b];
      var dx = b.x - a.x, dz = b.z - a.z;
      var len = Math.sqrt(dx * dx + dz * dz) || 1;
      var ux = dx / len, uz = dz / len;
      var nx = -uz, nz = ux; /* right of a->b (drive on the right) */
      for (var s = -1; s <= 1; s += 2) {
        for (var k = 0; k < 2; k++) {
          var h = hash01(i * 97 + (s + 1) * 13 + k * 7);
          var t = 0.2 + h * 0.6;
          var px = a.x + dx * t + nx * s * 4.75;
          var pz = a.z + dz * t + nz * s * 4.75;
          /* keep the pinned start pose clear of parked cars */
          if (W.startPos) {
            var sdx = px - W.startPos.x, sdz = pz - W.startPos.z;
            if (sdx * sdx + sdz * sdz < 144) continue;
          }
          /* that side's travel direction (drive on the right): the s>0 side
             is the right of a->b, where a->b traffic drives */
          var fx = s > 0 ? ux : -ux;
          var fz = s > 0 ? uz : -uz;
          var ci = Math.floor(hash01(i * 31 + k * 17 + (s + 1) * 5) * palette.length) % palette.length;
          each(jobs, [{ x: px, z: pz, turn: Math.atan2(-fx, -fz), paint: palette[ci] }], function (c) {
            var car = RC.models.vehicles.sedan(c.paint);
            car.position.set(c.x, 0, c.z);
            car.rotation.y = c.turn;
            stand(car);
          });
        }
      }
    }
    return RC.placementWork.run(jobs);
  }

  /* Guarded placements for model files not merged yet: the code below
   * activates as soon as RC.models.airport / .railway / .decals exist
   * (adding their script tags activates them). Coordinates per the
   * town map. */
  /* Distance along the ray (ox,oz)+t*(dx,dz), t>0, where it crosses edge
     e's centreline segment, or -1 when it misses. 2D cross products. */
  function rayEdgeT(ox, oz, dx, dz, e) {
    var a = W.graph.nodes[e.a], b = W.graph.nodes[e.b];
    if (!a || !b) return -1;
    var ex = b.x - a.x, ez = b.z - a.z;
    var den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-6) return -1;
    var t = ((a.x - ox) * ez - (a.z - oz) * ex) / den;
    var s = ((a.x - ox) * dz - (a.z - oz) * dx) / den;
    if (t <= 0 || s < 0 || s > 1) return -1;
    return t;
  }

  /* The first right from the park. Work in door coordinates: +Z runs
     from the threshold to the pavement, +X across the front garden. */
  function frontGarden(house, x, z, distance) {
    var cottage = house.x === -472.5 && house.z === -226.5;
    var opposite = house.x === -428.5 && house.z === -225.5;
    var corner = house.x === -374.5 && house.z === -226.5;
    var south = house.x === -371.5 && house.z === -175.5;
    if (!cottage && !opposite && !corner && !south) return false;

    var garden = new THREE.Group();
    garden.name = 'front-garden';
    garden.position.set(x, 0, z);
    /* what encloses it is garden-boundaries.js's */
    garden.rotation.y = house.rotY;
    /* The door origin includes 12 cm beyond the wall. Start beneath
       the cottage's outer step or the ordinary house's threshold. */
    var start = cottage ? 1.86 : -0.12;
    var path = RC.models.gardenPath(distance - start, { rise: 0.15, seed: Math.round(-x) });
    path.position.z = (distance + start) / 2;
    garden.add(path);

    W.root.add(garden);
    RC.sceneryQuality.add(garden, true);
    cullables.push({ obj: garden, x: x, z: z, reach: distance + 2 });
    return true;
  }

  /* Every landmark is a permanent address, whether or not it has a door. */
  function landmark(model, obj, x, z) {
    obj.position.set(x, 0, z);
    W.root.add(obj);
    RC.buildingPlacements.register({ model: model, x: x, z: z }, obj);
    if (RC.interiorColumns) RC.interiorColumns.add(obj);
    if (RC.buildingRegistry) RC.buildingRegistry.clear();
  }

  function decal(fn, args, x, z, rotY) {
    if (typeof fn !== 'function') return null;
    var obj = fn.apply(null, args);
    if (!obj) return null;
    obj.position.set(x, 0, z);
    obj.rotation.y = rotY || 0;
    W.root.add(obj);
    return obj;
  }

  function buildGuardedExtras() {
    var jobs = [function () {
      RC.aircraftHulls.meshes.length = 0;
      if (RC.models && RC.gardenBoundaries) RC.gardenBoundaries.build(W.root);
    }];
    if (!RC.models) return RC.placementWork.run(jobs);
    var M = RC.models;

    if (M.helicopter) {
      /* on the apron by the hangar, noses to the runway */
      each(jobs, [[-26, false], [-44, true]], function (spot) {
        var heli = M.helicopter.create({ police: spot[1] });
        heli.position.set(spot[0], 0, 455);
        heli.rotation.y = Math.PI;
        W.root.add(heli);
        RC.aircraftHulls.register(heli);
      });
    }

    if (M.airport) {
      if (M.airport.terminal) {
        jobs.push(function () { landmark('airport.terminal', M.airport.terminal(), 30, 400); });
      }
      if (M.airport.controlTower) {
        jobs.push(function () { landmark('airport.controlTower', M.airport.controlTower(), 48, 418); });
      }
      jobs.push(function () {
        if (M.aeroplane) {
          M.aeroplane.place(W.root);
          RC.aircraftHulls.register(M.aeroplane.plane);
        } else if (M.airport.propPlane) {
          var plane = M.airport.propPlane();
          plane.position.set(-70, 0, 480);
          plane.rotation.y = Math.PI / 2; /* aligned with the runway */
          W.root.add(plane);
        }
      });
    }

    if (M.fighterJet) {
      jobs.push(function () {
        M.fighterJet.place(W.root);
        RC.aircraftHulls.register(M.fighterJet.jet);
      });
    }

    if (M.railway && M.railway.railTrackPair) jobs.push(function () {
      /* two visual-only tracks, z=-560..-340, placed as one
         paired batch (plain parts merged across the pair, each track
         keeps its own gravel top). The pair sits at x=-555.5, so the
         tracks run at -558.5/-552.5: the station's west wall is at
         -549.3 and the backdrop tree line starts near -562.5, so both
         tracks pass behind the building with clear grass on either
         side (the old -552/-546 placement put the eastern track
         through the station's back wall). The world fades the ends
         into the tree line/fog */
      var pair = M.railway.railTrackPair(220, 6);
      pair.position.set(-555.5, 0, -450);
      W.root.add(pair);
      cullables.push({ obj: pair, x: -555.5, z: -450, reach: 112 });
    });

    if (M.decals) {
      var D = M.decals;
      var drivewayZ = function (x, zFrom, zTo) {
        var len = Math.abs(zTo - zFrom);
        if (len >= 2) decal(D.driveway, [len], x, (zFrom + zTo) / 2, 0);
      };
      var drivewayX = function (z, xFrom, xTo) {
        var len = Math.abs(xTo - xFrom);
        if (len >= 2) decal(D.driveway, [len], (xFrom + xTo) / 2, z, Math.PI / 2);
      };
      jobs.push(function () {
        /* hospital driveway: Main St north edge (z=-308) to the building's
           south face */
        var hosp = placedByPoi.hospital;
        if (hosp && hosp.userData.size) {
          drivewayZ(-250, hosp.position.z + hosp.userData.size.z / 2, -308);
        }
        /* clinic driveway: x=100 road west edge (x=96) to the east face */
        var clinic = placedByPoi.clinic;
        if (clinic && clinic.userData.size) {
          drivewayX(-450, clinic.position.x + clinic.userData.size.z / 2, 96);
        }
        /* blue house driveway: North St south edge (z=-494) to the north face */
        var bh = placedByPoi.blueHouse;
        if (bh && bh.userData.size) {
          drivewayZ(-150, -494, bh.position.z - bh.userData.size.z / 2);
        }
        /* farm driveways (barns are 20x12) */
        drivewayX(-430, 104, 144);   /* A: x=100 road -> barn west face */
        drivewayZ(250, 66, 96);      /* B: z=100 road -> barn south face */
        drivewayZ(-150, 266, 296);   /* C: z=300 road -> barn south face */
        drivewayZ(250, 304, 444);    /* D: z=300 road -> barn north face */
      });
      /* paved drives to the forecourts of the businesses */
      jobs.push(function () { if (RC.homeDriveways) RC.homeDriveways.build(W.root); });
      each(jobs, RC.data.serviceDrives || [], function (row) {
        if (row.home) return;
        var drive = RC.models.serviceDrive && RC.models.serviceDrive(row);
        if (drive) W.root.add(drive);
      });
      /* crop fields over the field rects, rows along the long axis */
      jobs.push(function () { decal(D.cropField, [100, 120], 170, -430, Math.PI / 2); });  /* A 120x100 */
      jobs.push(function () { decal(D.cropField, [100, 150], 215, -10, Math.PI / 2); });    /* B 150x100 */
      jobs.push(function () { decal(D.cropField, [160, 200], -150, 200, Math.PI / 2); });   /* C 200x160 */
      jobs.push(function () { decal(D.cropField, [140, 190], 245, 450, Math.PI / 2); });    /* D 190x140 */
      /* runway: 240x24 centered (0,480) */
      jobs.push(function () { decal(D.runwayStrip, [], 0, 480, 0); });
      /* parking: clinic lot + airport turnaround at N24 */
      jobs.push(function () { decal(D.parkingLot, [20, 14], 80, -468, 0); });
      jobs.push(function () { decal(D.parkingLot, [30, 20], 0, 432, 0); });
      /* park block paths: a crossing at the park center. 84 m so
         each end tucks 1 m under the raised block-side sidewalks (inner
         edges 82 m apart) - at 80 m every end stopped 1 m short on grass
         with a squared cut. Curb ramps carry the flush path up to the
         raised sidewalk tops at all four ends. */
      jobs.push(function () { decal(D.parkPath, [84, true], -450, -150, 0); });
      jobs.push(function () { decal(D.parkPath, [84, true], -450, -150, Math.PI / 2); });

      /* Front paths for city houses: a paved walk from each door to the nearest road's
         sidewalk, built from the park path factory (sidewalk texture,
         curb ramp at the road end). Both ends tuck under what they meet
         — the door end hides its ramp inside the house, the road end
         tucks 1 m under the raised sidewalk so the ramp meets its top —
         and the tiling is baked into the UVs so the whole set bakes into
         one mesh (one draw call) like the intersection paint below. */
      if (typeof D.parkPath === 'function' && W.graph && placedHouses.length) {
        var pathGroups = [];
        each(jobs, placedHouses, function (hs) {
          var outX = Math.sin(hs.rotY), outZ = Math.cos(hs.rotY);
          var halfD = (hs.size ? hs.size.z : 8) / 2 + 0.12;
          var door = hs.door || 0;
          var ox = hs.x + outX * halfD + outZ * door, oz = hs.z + outZ * halfD - outX * door;
          var bestT = -1, bestCls = 'street';
          for (var ei2 = 0; ei2 < W.graph.edges.length; ei2++) {
            var t2 = rayEdgeT(ox, oz, outX, outZ, W.graph.edges[ei2]);
            if (t2 > 0 && (bestT < 0 || t2 < bestT)) { bestT = t2; bestCls = W.graph.edges[ei2].class; }
          }
          if (bestT < 0 || bestT > 45) return;
          var vis = bestT - widthOf(bestCls) / 2 - 3;  /* stop at the 3 m sidewalk */
          if (vis < 3) return;
          if (frontGarden(hs, ox, oz, vis)) return;
          var pathL = vis + 1 + 2.5;                /* road tuck 1 m + door tuck 2.5 m */
          if (pathL <= 4) return;
          var midD = (vis - 1.5) / 2;
          var grp = decal(D.parkPath, [pathL, true],
            ox + outX * midD, oz + outZ * midD, Math.atan2(outX, outZ));
          if (!grp) return;
          /* bake the 3 m tiling into the UVs so one shared material
             serves every path (plane v spans the length, ramps are in
             metres from the extrude UV generator) */
          var planeUv = grp.children[0] && grp.children[0].geometry &&
            grp.children[0].geometry.attributes.uv;
          if (planeUv) {
            for (var ui = 0; ui < planeUv.count; ui++) planeUv.setY(ui, planeUv.getY(ui) * (pathL / 3));
          }
          for (var ci = 1; ci < grp.children.length; ci++) {
            var cuv = grp.children[ci].geometry && grp.children[ci].geometry.attributes.uv;
            if (!cuv) continue;
            for (var ui2 = 0; ui2 < cuv.count; ui2++) {
              cuv.setX(ui2, cuv.getX(ui2) / 3);
              cuv.setY(ui2, cuv.getY(ui2) / 3);
            }
          }
          pathGroups.push(grp);
        });
        jobs.push(function () {
          if (pathGroups.length) {
            var walkTex = null;
            try {
              if (RC.textures && typeof RC.textures.sidewalk === 'function') walkTex = RC.textures.sidewalk();
            } catch (e) { walkTex = null; }
            if (walkTex) {
              walkTex.wrapS = THREE.RepeatWrapping;
              walkTex.wrapT = THREE.RepeatWrapping;
              walkTex.repeat.set(1, 1);
            }
            var pathsMerged = mergeDecalMeshes(pathGroups, {
              map: walkTex, color: walkTex ? 0xffffff : 0x99998f, roughness: 0.95, metalness: 0
            }, 'front-paths');
            if (pathsMerged) W.root.add(pathsMerged);
            disposeGroups(pathGroups);
          }
        });
      }

      /* intersection paint: the deterministic placement list from
         decals.js (crosswalks, lane arrows), created through the same
         decal() helper as the other decals, then baked into one mesh
         so ~a hundred small paint quads cost a single draw call */
      jobs.push(function () {
        if (W.intersectionMarks && W.intersectionMarks.length) {
          var paintGroups = [];
          for (var mi = 0; mi < W.intersectionMarks.length; mi++) {
            var mk = W.intersectionMarks[mi];
            var obj = decal(D[mk.make], mk.args, mk.x, mk.z, mk.rotY);
            if (obj) paintGroups.push(obj);
          }
          var paintMerged = mergeDecalMeshes(paintGroups, {
            color: 0xf0f0e8, roughness: 0.9, metalness: 0,
            polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
          }, 'markings-intersection');
          if (paintMerged) W.root.add(paintMerged);
          disposeGroups(paintGroups);
        }
      });

      /* manhole covers and kerb drains, laid on the shaped road */
      jobs.push(function () {
        if (M.streetIronwork && RC.roadProfile && RC.roadProfile.ready) {
          var iron = M.streetIronwork.build({
            graph: W.graph, patchHalf: patchHalf, laneOffset: LANE_OFFSET,
            marks: W.intersectionMarks || [], hash: edgeHash
          });
          W.root.add(iron.group);
          if (RC.roadDetails) {
            W.root.add(RC.roadDetails.build({
              covers: iron.covers, marks: W.intersectionMarks || [], hash: edgeHash
            }).mesh);
          }
        }
      });
    }
    return RC.placementWork.run(jobs);
  }

  return {
    updateParkedBatchParts: updateParkedBatchParts,
    buildParkedCars: buildParkedCars,
    settleParked: settleParked,
    buildPlacements: buildPlacements,
    buildGuardedExtras: buildGuardedExtras
  };
};
