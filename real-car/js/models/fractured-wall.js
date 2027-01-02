/* Ground courses of the actual facade. Split its triangles along the bed
 * and head joints, interpolating UVs, colours and normals. While bonded,
 * solids share the building's draw calls and internal faces are culled.
 * Only pieces that move or expose a return need a separate instance. */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.fracturedWall = (function () {
  'use strict';

  var layouts = new Map(), walls = new WeakMap(), nearby = [], active = [];
  var cube, material, depth = 0.14;
  var pose = new THREE.Object3D(), tint = new THREE.Color();
  var EPS = 0.0001;

  function register(body, timber) {
    if (walls.has(body)) return;
    var finish = body.userData.wallFinish;
    if (finish) timber = finish === 'lap' || finish === 'batten';
    var wall = { body: body, timber: timber, pieces: new Map(), meshes: [],
      moving: [], settled: new Map() };
    walls.set(body, wall);
    nearby.push(wall);
  }

  /* Use the same bond pattern for equal spans. Alternating courses run
     right through the corner in one direction and butt up in the other. */
  function courses(length, wall, alongX) {
    var timber = wall.timber, data = wall.body.userData;
    var batten = data.wallFinish === 'batten';
    var pitch = batten ? 1 / 3 : timber ? 1.12 : 0.25;
    var h = batten ? 0.82 : timber ? 1 / 7 : 1 / 12;
    var base = 0;
    if (wall.body.name === 'house') {
      base = 0.28;
      var height = data.size.height;
      h = (height - base) / Math.max(1, Math.round(height / 3)) / (timber ? 16 : 32);
    }
    var key = [length, pitch, h, base, alongX].join('/');
    if (layouts.has(key)) return layouts.get(key);
    var rows = [];
    for (var i = 0; base + i * h < 1.65; i++) {
      var thru = (i % 2 === 0) === alongX;
      var end = thru ? length : length - depth;
      var edges = [0];
      if (!thru) edges.push(depth);
      for (var u = thru ? pitch : depth + pitch / 2; u < end - pitch / 3; u += pitch) edges.push(u);
      edges.push(end);
      if (!thru) edges.push(length);
      rows.push({ y: base + i * h, top: base + (i + 1) * h, edges: edges, thru: thru });
    }
    layouts.set(key, rows);
    return rows;
  }

  function outline(body) {
    var s = body.userData.size, plan = body.userData.plan;
    var x = s.x / 2, z = s.z / 2;
    var points = body.name === 'home' && plan ? plan.outline : [[-x, z], [x, z], [x, -z], [-x, -z]];
    return points.map(function (a, i) {
      var b = points[(i + 1) % points.length], alongX = a[1] === b[1];
      var axis = alongX ? 0 : 2, length = Math.abs(b[axis / 2] - a[axis / 2]);
      var sign = Math.sign(b[axis / 2] - a[axis / 2]);
      return { axis: axis, start: a[axis / 2], sign: sign, plane: a[1 - axis / 2],
        nx: alongX ? 0 : -sign, nz: alongX ? sign : 0, length: length, i: i };
    });
  }

  function clip(poly, axis, line, sign) {
    var result = [], a = poly[poly.length - 1];
    for (var i = 0; i < poly.length; i++) {
      var b = poly[i], p = sign * (a[axis] - line), q = sign * (b[axis] - line);
      if ((p < 0) !== (q < 0)) {
        var t = p / (p - q), v = [];
        for (var k = 0; k < a.length; k++) v.push(a[k] + (b[k] - a[k]) * t);
        result.push(v);
      }
      if (q >= 0) result.push(b);
      a = b;
    }
    return result;
  }

  function piece(wall, face, row, col, poly, colour) {
    var band = face.rows[row], edges = band.edges;
    // The short exposed end is part of the brick on the other face.
    if (!band.thru && (col === 0 || col === edges.length - 2)) {
      var faces = wall.faces, first = col === 0;
      face = faces[(face.i + (first ? faces.length - 1 : 1)) % faces.length];
      col = first ? face.rows[row].edges.length - 2 : 0;
    }
    var key = face.i + '/' + row + '/' + col;
    var p = wall.pieces.get(key);
    if (!p) {
      p = { id: key, face: face, row: row, col: col, spans: [], links: [], damage: 0,
        lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity], colour: colour };
      wall.pieces.set(key, p);
    }
    for (var j = 0; j < poly.length; j++) {
      for (var a = 0; a < 3; a++) {
        p.lo[a] = Math.min(p.lo[a], poly[j][a]);
        p.hi[a] = Math.max(p.hi[a], poly[j][a]);
      }
    }
    return p;
  }

  function* partition(wall, mesh, inverse) {
    var src = mesh.geometry, attrs = src.attributes, pos = attrs.position;
    if (!pos || mesh.isInstancedMesh || mesh.isSkinnedMesh || mesh.material.transparent) return;
    var mat = new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
    var bounds = src.boundingBox;
    if (!bounds) { src.computeBoundingBox(); bounds = src.boundingBox; }
    var box = bounds.clone().applyMatrix4(mat);
    if (box.min.y > 1.8 || box.max.y < 0.12 || box.max.y - box.min.y < 0.35) return;
    var names = Object.keys(attrs), arrays = {}, groups = [], spans = [];
    names.forEach(function (name) { arrays[name] = []; });
    var v = new THREE.Vector3(), vertices = [];
    function vertex(i) {
      if (src.index) i = src.index.getX(i);
      if (vertices[i]) return vertices[i];
      var point = v.fromBufferAttribute(pos, i).applyMatrix4(mat).toArray();
      names.forEach(function (name) {
        var attr = attrs[name];
        for (var j = 0; j < attr.itemSize; j++) point.push(attr.array[i * attr.itemSize + j]);
      });
      return (vertices[i] = point);
    }
    function add(p) {
      var k = 3;
      for (var i = 0; i < names.length; i++) {
        var name = names[i];
        for (var j = 0; j < attrs[name].itemSize; j++) arrays[name].push(p[k++]);
      }
    }
    function emit(poly, owner) {
      var start = arrays.position.length / 3;
      for (var i = 2; i < poly.length; i++) {
        add(poly[0]); add(poly[i - 1]); add(poly[i]);
      }
      if (owner) spans.push({ owner: owner, start: start, end: arrays.position.length / 3 });
    }
    function* split(a, b, c, colour) {
      var tri = [a, b, c], bottom = Math.min(a[1], b[1], c[1]), top = Math.max(a[1], b[1], c[1]);
      if (bottom >= 1.8 || top <= 0 || top - bottom < 0.18) return emit(tri);
      var face = wall.faces.find(function (f) {
        var k = 2 - f.axis;
        return Math.abs(a[k] - f.plane) < 0.025 && Math.abs(a[k] - b[k]) < EPS &&
          Math.abs(a[k] - c[k]) < EPS && tri.every(function (p) {
            var u = (p[f.axis] - f.start) * f.sign;
            return u >= -EPS && u <= f.length + EPS;
          });
      });
      if (!face) return emit(tri);
      var axis = face.axis, s = face.sign, rows = face.rows;
      emit(clip(tri, 1, rows[rows.length - 1].top, 1));
      if (bottom < rows[0].y) emit(clip(tri, 1, rows[0].y, -1));
      for (var r = 0; r < rows.length; r++) {
        var band = rows[r];
        if (top <= band.y || bottom >= band.top) continue;
        yield;
        var strip = clip(clip(tri, 1, band.y, 1), 1, band.top, -1);
        var lo = Infinity, hi = -Infinity;
        strip.forEach(function (p) {
          var u = (p[axis] - face.start) * s;
          lo = Math.min(lo, u); hi = Math.max(hi, u);
        });
        for (var j = 0; j < band.edges.length - 1; j++) {
          var left = band.edges[j], right = band.edges[j + 1];
          if (lo >= right - EPS || hi <= left + EPS) continue;
          var poly = clip(clip(strip, axis, face.start + left * s, s), axis, face.start + right * s, -s);
          if (poly.length >= 3) emit(poly, piece(wall, face, r, j, poly, colour));
        }
      }
    }
    var count = src.index ? src.index.count : pos.count;
    var ranges = src.groups.length ? src.groups : [{ start: 0, count: count, materialIndex: 0 }];
    for (var g of ranges) {
      var start = arrays.position.length / 3;
      var m = Array.isArray(mesh.material) ? mesh.material[g.materialIndex] : mesh.material;
      for (var i = g.start; i < g.start + g.count; i += 3) {
        if (i % 192 === 0) yield;
        yield* split(vertex(i), vertex(i + 1), vertex(i + 2), m.color);
      }
      groups.push({ start: start, count: arrays.position.length / 3 - start, materialIndex: g.materialIndex });
    }
    if (!spans.length) return;
    var geo = new THREE.BufferGeometry();
    names.forEach(function (name) {
      var a = attrs[name];
      geo.setAttribute(name, new THREE.BufferAttribute(new a.array.constructor(arrays[name]), a.itemSize, a.normalized));
    });
    geo.groups = groups;
    var index = new (arrays.position.length / 3 > 65535 ? Uint32Array : Uint16Array)(arrays.position.length / 3);
    for (var i = 0; i < index.length; i++) index[i] = i;
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.boundingBox = bounds.clone();
    if (!src.boundingSphere) src.computeBoundingSphere();
    geo.boundingSphere = src.boundingSphere.clone();
    spans.forEach(function (span) { span.geo = geo; span.owner.spans.push(span); });
    wall.meshes.push({ mesh: mesh, src: src, geo: geo });
    mesh.geometry = geo;
  }

  function join(a, b) {
    if (!b || a === b || a.links.some(function (link) { return link.other === b; })) return;
    for (var k = 0; k < 3; k++) if (a.hi[k] < b.lo[k] - EPS || b.hi[k] < a.lo[k] - EPS) return;
    // Vary the strength of individual mortar joints. Both ends refer to
    // the same bond, including returns onto the adjoining wall.
    var joint = Math.sin(41 * a.row + 23 * a.col + 73 * b.row + 7 * b.col);
    var bond = { strength: 1, resistance: 1 + joint * 0.36 };
    a.links.push({ other: b, bond: bond });
    b.links.push({ other: a, bond: bond });
  }

  function* prepare(wall) {
    var body = wall.body;
    wall.faces = outline(body);
    wall.faces.forEach(function (f) { f.rows = courses(f.length, wall, !f.axis); });
    body.updateWorldMatrix(true, true);
    var inverse = body.matrixWorld.clone().invert();
    var level = body.levels ? body.levels[0].object : body;
    var meshes = [];
    level.traverse(function (mesh) {
      if (mesh.isMesh && !mesh.userData.ruin) meshes.push(mesh);
    });
    for (var mesh of meshes) yield* partition(wall, mesh, inverse);
    var corners = [];
    var steps = 0;
    for (var p of wall.pieces.values()) {
      if (++steps % 64 === 0) yield;
      var f = p.face, k = 2 - f.axis, dir = f.nx || f.nz;
      p.lo[k] = f.plane - (dir > 0 ? depth : 0);
      p.hi[k] = p.lo[k] + depth;
      p.center = new THREE.Vector3().fromArray(p.lo).lerp(new THREE.Vector3().fromArray(p.hi), 0.5);
      p.size = new THREE.Vector3().fromArray(p.hi).sub(new THREE.Vector3().fromArray(p.lo));
      if (p.col <= 1 || p.col >= f.rows[p.row].edges.length - 3) corners.push(p);
    }
    for (var p of wall.pieces.values()) {
      if (++steps % 64 === 0) yield;
      for (var j = -2; j <= 2; j++) {
        join(p, wall.pieces.get(p.face.i + '/' + (p.row - 1) + '/' + (p.col + j)));
      }
      join(p, wall.pieces.get(p.face.i + '/' + p.row + '/' + (p.col - 1)));
    }
    corners.forEach(function (a, i) {
      for (var j = 0; j < i; j++) if (a.face !== corners[j].face) join(a, corners[j]);
    });
    if (RC.models.structuralDeformation) RC.models.structuralDeformation.measurePieces(wall.pieces);
  }

  // Only nearby buildings need individual joints in their close LOD.
  // Spread layout work across the approach, never defer an actual hit.
  function advance(wall, until) {
    if (!wall.job) wall.job = prepare(wall);
    do {
      if (wall.job.next().done) {
        wall.job = null;
        wall.ready = true;
        break;
      }
    } while (performance.now() < until);
  }

  function restore(wall) {
    wall.ready = false;
    wall.job = null;
    wall.think = 0;
    var activeAt = active.indexOf(wall);
    if (activeAt >= 0) active.splice(activeAt, 1);
    wall.meshes.forEach(function (m) {
      if (m.mesh.geometry === m.geo) m.mesh.geometry = m.src;
      m.geo.dispose();
    });
    if (wall.batch) {
      wall.batch.removeFromParent();
      wall.batch.dispose();
      wall.batch = null;
    }
    wall.meshes.length = wall.moving.length = 0;
    wall.settled.clear();
    wall.pieces.clear();
    wall.faces = null;
  }

  function fractureCube() {
    var geo = new THREE.BoxGeometry(1, 1, 1, 2, 2, 2).toNonIndexed();
    var at = geo.attributes.position;
    for (var i = 0; i < at.count; i++) {
      var x = at.getX(i), y = at.getY(i), z = at.getZ(i);
      /* The same original corner gets the same offset on every face. */
      at.setXYZ(i,
        Math.max(-0.5, Math.min(0.5, x + Math.sin(y * 19.3 + z * 23.1 + x * 7.7) * 0.018)),
        Math.max(-0.5, Math.min(0.5, y + Math.sin(z * 17.7 + x * 29.2 + y * 5.3) * 0.018)),
        Math.max(-0.5, Math.min(0.5, z + Math.sin(x * 21.1 + y * 13.9 + z * 6.1) * 0.018)));
    }
    geo.computeVertexNormals();
    var normal = geo.attributes.normal, colours = new Float32Array(at.count * 3);
    for (var j = 0; j < at.count; j++) {
      var fresh = Math.abs(normal.getY(j)) > 0.55 ? 1 : 0;
      colours[j * 3] = 1 + fresh * 0.15;
      colours[j * 3 + 1] = 1 + fresh * 0.07;
      colours[j * 3 + 2] = 1 - fresh * 0.04;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    return geo;
  }

  function expose(wall, p) {
    if (p.removed || p.slot !== undefined) return;
    if (!wall.batch || wall.batch.count === wall.batch.instanceMatrix.count) {
      var old = wall.batch;
      cube = cube || fractureCube();
      material = material || new THREE.MeshStandardMaterial({ roughness: 0.94, vertexColors: true });
      var batch = wall.batch = new THREE.InstancedMesh(cube, material, old ? old.count * 2 : 128);
      batch.count = 0;
      // Include the short flight of fragments beyond the footprint.
      var size = wall.body.userData.size;
      batch.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Math.hypot(size.x, size.z) / 2 + 6);
      batch.receiveShadow = true;
      batch.position.copy(wall.body.getWorldPosition(new THREE.Vector3()));
      batch.quaternion.copy(wall.body.getWorldQuaternion(new THREE.Quaternion()));
      RC.core.scene.add(batch);
      if (old) {
        batch.instanceMatrix.array.set(old.instanceMatrix.array);
        batch.setColorAt(0, tint);
        batch.instanceColor.array.set(old.instanceColor.array);
        batch.count = old.count;
        old.removeFromParent();
        old.dispose();
      } else active.push(wall);
    }
    p.slot = wall.batch.count++;
    p.position = p.center.clone();
    p.rotation = new THREE.Euler();
    tint.copy(p.colour || material.color).multiplyScalar(0.48 + 0.08 * ((p.col + 3 * p.row) % 4));
    if (wall.body.userData.wallColour) tint.set(wall.body.userData.wallColour);
    if (wall.timber) {
      /* a painted board, pale wood where it split */
      tint.lerp(new THREE.Color(0xc9a575), 0.3);
      tint.multiplyScalar(0.88 + 0.06 * ((p.col + p.row * 3) % 5));
    } else {
      tint.lerp(new THREE.Color(0x8c402a), 0.55);
      tint.multiplyScalar(0.62 + 0.11 * ((p.col + p.row * 3) % 5));
    }
    wall.batch.setColorAt(p.slot, tint);
    wall.batch.instanceColor.needsUpdate = true;
    place(wall, p);
  }

  function place(wall, p) {
    pose.position.copy(p.position);
    pose.rotation.copy(p.rotation);
    pose.scale.copy(p.size).multiplyScalar(p.shifted ? 0.945 : 0.975);
    if (!p.detached) {
      var strain = p.poseStrain || 0, seam = p.poseSeam || 0;
      pose.scale.y *= Math.max(0.72, 1 - strain * 0.22);
      pose.scale[p.face.nx ? 'z' : 'x'] *= Math.max(0.88, 1 - seam * 0.1);
    }
    /* a brick still in the wall ends before the plaster of the room */
    if (!p.detached) {
      var out = p.face.nx || p.face.nz, axis = p.face.nx ? 'x' : 'z';
      pose.scale[axis] *= 0.65;
      pose.position[axis] += out * p.size[axis] * 0.175;
    }
    pose.updateMatrix();
    wall.batch.setMatrixAt(p.slot, pose.matrix);
    wall.batch.instanceMatrix.needsUpdate = true;
  }

  function bent(wall, p) {
    var n = p.face, wobble = Math.sin(17 * p.col + 91 * p.row);
    var strain = p.poseStrain || 0, seam = p.poseSeam || 0;
    var amount = p.damage * (0.052 + wobble * 0.024) + strain * (0.045 + wobble * 0.012);
    p.position.copy(p.center);
    /* The lower bed stays on its support while the piece compresses. */
    p.position.y -= p.size.y * strain * 0.11;
    p.position.x -= n.nx * (amount + seam * 0.025);
    p.position.z -= n.nz * (amount + seam * 0.025);
    p.position[n.nx ? 'z' : 'x'] += wobble * seam * 0.02;
    p.rotation.y = wobble * (amount + seam * 0.02) * 3;
    p.rotation.x = n.nz * wobble * (amount + strain * 0.03) * 4 + n.nz * strain * 0.12 * wobble;
    p.rotation.z = -n.nx * wobble * (amount + strain * 0.03) * 4 - n.nx * strain * 0.12 * wobble;
    place(wall, p);
  }

  function disturb(wall, p, impulse, speed) {
    expose(wall, p);
    if (!p.shifted) {
      p.shifted = true;
      p.spans.forEach(function (s) {
        var index = s.geo.index;
        for (var i = s.start; i < s.end; i++) index.setX(i, s.start);
        index.needsUpdate = true;
        s.geo.userData.loosened = true;
      });
      p.links.forEach(function (link) { expose(wall, link.other); });
    }
    var n = p.face, wobble = Math.sin(17 * p.col + 91 * p.row);
    if (p.damage < 1) {
      bent(wall, p);
      return;
    }
    p.links.forEach(function (link) { link.bond.strength = 0; });
    p.detached = true;
    p.velocity = impulse.clone().multiplyScalar(Math.min(4, speed * 0.17));
    // Some fragments rebound off the inner leaf, others travel into the room.
    if (wobble > 0) {
      var bounce = 1.45 * Math.min(0, p.velocity.x * n.nx + p.velocity.z * n.nz);
      p.velocity.x -= n.nx * bounce;
      p.velocity.z -= n.nz * bounce;
    }
    p.velocity.y = 0.45 + wobble * 0.7;
    p.spin = new THREE.Vector3(n.nz * 5, wobble * 6, -n.nx * 5);
    wall.moving.push(p);
  }

  function strike(body, contact, speed, timber) {
    register(body, timber);
    var wall = walls.get(body);
    if (!wall.ready) advance(wall, Infinity);
    timber = wall.timber;
    var inv = body.matrixWorld.clone().invert();
    var at = new THREE.Vector3(contact.x, RC.car.groundHeight(contact.x, contact.z) + 0.55, contact.z).applyMatrix4(inv);
    var dir = new THREE.Vector3(-contact.nx, 0, -contact.nz).transformDirection(inv);
    var hit = contact.bumper, tests = [at];
    if (hit) {
      dir.set(hit.vx, 0, hit.vz).transformDirection(inv);
      for (var i = -4; i <= 4; i++) {
        var u = i * hit.hx / 4;
        var point = new THREE.Vector3(hit.x + hit.c * u, 0, hit.z - hit.s * u).applyMatrix4(inv);
        point.y = at.y;
        tests.push(point, point.clone().addScaledVector(dir, -hit.travel));
      }
    }
    var radius = Math.min(0.86, 0.22 + speed * 0.024), touched = [];
    wall.pieces.forEach(function (p) {
      if (p.detached || p.removed || Math.abs(p.center.y - at.y) > radius + 0.12 ||
          Math.abs(p.center.x - at.x) + Math.abs(p.center.z - at.z) > 4.5) return;
      var d = Infinity;
      tests.forEach(function (q) {
        var dx = Math.max(0, p.lo[0] - q.x, q.x - p.hi[0]);
        var dy = Math.max(0, p.lo[1] - q.y, q.y - p.hi[1]);
        var dz = Math.max(0, p.lo[2] - q.z, q.z - p.hi[2]);
        d = Math.min(d, Math.sqrt(dx * dx + 1.7 * dy * dy + dz * dz));
      });
      if (d >= radius) return;
      var force = speed / (timber ? 7 : 9) * Math.pow(1 - d / radius, 1.45);
      var hold = 0;
      p.links.forEach(function (l) {
        var bond = l.bond;
        hold += bond.resistance * bond.strength;
        bond.strength = Math.max(0, bond.strength - force * 0.52 / bond.resistance);
      });
      var hardness = 1 + 0.32 * Math.sin(51 * p.col + 17 * p.row + 31 * p.face.i);
      p.damage += force / (hardness + 0.09 * hold);
      if (p.damage > 0.22) touched.push(p);
    });
    // A loose header transmits a fraction of the blow around the corner.
    var spread = new Map();
    touched.forEach(function (p) {
      p.links.forEach(function (l) {
        var b = l.other;
        if (b.detached || b.removed || b.damage > 0.22) return;
        spread.set(b, Math.max(spread.get(b) || 0, 0.36 * (1 - l.bond.strength)));
      });
    });
    spread.forEach(function (load, p) {
      p.damage += load;
      if (p.damage > 0.22) touched.push(p);
    });
    touched.forEach(function (p) { disturb(wall, p, dir, speed); });
    changed(body, wall, touched.length);
    return touched.length;
  }

  function changed(body, wall, count) {
    if (count && RC.models.interiorDamage) RC.models.interiorDamage.struck(body);
    wall.meshes.forEach(function (m) {
      if (!m.geo.userData.loosened) return;
      delete m.geo.userData.loosened;
      RC.buildingDamage.wallChanged(body, m.mesh, m.geo);
    });
  }

  /* All of the wall within rect (the house's frame) goes, up to the header,
     thrown the way velocity (world) points. */
  function punch(body, rect, velocity, speed) {
    register(body, true);
    var wall = walls.get(body), count = 0;
    if (!wall.ready) advance(wall, Infinity);
    var dir = new THREE.Vector3(velocity.x, 0, velocity.z).normalize()
      .transformDirection(body.matrixWorld.clone().invert());
    wall.pieces.forEach(function (p) {
      if (p.detached || p.removed || p.center.x < rect.x0 || p.center.x > rect.x1 ||
          p.center.z < rect.z0 || p.center.z > rect.z1) return;
      p.damage = 1;
      disturb(wall, p, dir, speed);
      count++;
    });
    changed(body, wall, count);
    return count;
  }

  // Resting fragments form local supports. Moving pieces exchange normal
  // momentum once per pair, independent of the total debris left in town.
  function pile(wall, p, insert) {
    var x = Math.floor(p.position.x * 2), z = Math.floor(p.position.z * 2);
    var key = x * 4096 + z;
    if (insert) {
      if (!wall.settled.has(key)) wall.settled.set(key, []);
      wall.settled.get(key).push(p);
      return;
    }
    /* indoors it comes to rest on the floor of the room */
    var size = wall.body.userData.size;
    var indoors = Math.abs(p.position.x) < size.x / 2 && Math.abs(p.position.z) < size.z / 2;
    var data = wall.body.userData;
    var floor = indoors ? data.floorY || data.plan && data.plan.floorY || 0 : 0, reach = wall.timber ? 3 : 1;
    for (var i = -reach; i <= reach; i++) {
      for (var j = -reach; j <= reach; j++) {
        var stack = wall.settled.get(key + i * 4096 + j);
        if (!stack) continue;
        for (var k = 0; k < stack.length; k++) {
          var b = stack[k];
          if (Math.abs(b.position.x - p.position.x) < (b.size.x + p.size.x) * 0.45 &&
              Math.abs(b.position.z - p.position.z) < (b.size.z + p.size.z) * 0.45) {
            floor = Math.max(floor, b.position.y + b.size.y / 2);
          }
        }
      }
    }
    /* broken wall slumps: a heap stays low however much lands on it */
    if (p.shard) floor = Math.min(floor, p.rest);
    return floor + p.size.y / 2;
  }

  var normal = new THREE.Vector3();
  function collide(p, b) {
    normal.subVectors(p.position, b.position);
    var distance = normal.length();
    if (!distance || distance > 0.13) return;
    normal.divideScalar(distance);
    var closing = b.velocity.dot(normal) - p.velocity.dot(normal);
    if (closing <= 0) return;
    p.velocity.addScaledVector(normal, 0.6 * closing);
    b.velocity.addScaledVector(normal, -0.6 * closing);
  }

  function move(wall, dt) {
    var count = Math.max(1, Math.ceil(dt * 90)), h = dt / count;
    for (var j = 0; j < count; j++) {
      for (var i = wall.moving.length - 1; i >= 0; i--) {
        var p = wall.moving[i], v = p.velocity, r = p.rotation;
        if (p.wait > 0) { p.wait -= h; continue; }   /* what is under it goes first */
        v.y -= 9.81 * h;
        p.position.addScaledVector(v, h);
        r.x += p.spin.x * h; r.y += p.spin.y * h; r.z += p.spin.z * h;
        /* a falling wall is too many to try against one another */
        if (!p.shard) {
          for (var k = i - 1; k >= 0; k--) if (!wall.moving[k].shard) collide(p, wall.moving[k]);
        }
        if (v.y < 0) {
          var floor = pile(wall, p, false);
          if (p.position.y < floor) {
            p.position.y = floor;
            v.y *= -0.23;
            v.x *= 0.6; v.z *= 0.6;
            p.spin.multiplyScalar(0.55);
            if (v.lengthSq() < 0.08) {
              r.x = r.z = 0;
              /* rubble lies every way, not stacked */
              if (p.shard) { r.x = p.tilt; r.z = -p.tilt * 0.6; }
              v.set(0, 0, 0);
              pile(wall, p, true);
              wall.moving.splice(i, 1);
            }
          }
        }
        if (j === count - 1 || !v.lengthSq()) place(wall, p);
      }
    }
  }

  function update(dt) {
    var deformation = RC.models.structuralDeformation;
    active.forEach(function (wall) {
      if (wall.moving.length) move(wall, dt);
      if (!deformation) return;
      wall.think = (wall.think || 0) + dt;
      if (wall.think >= 0.12) {
        wall.think = 0;
        deformation.measurePieces(wall.pieces);
        var lost = [];
        wall.pieces.forEach(function (p) {
          if (!p.detached && !p.removed && p.slot !== undefined && p.support <= 0.08) lost.push(p);
        });
        lost.forEach(function (p) {
          p.damage = 1;
          var n = p.face;
          disturb(wall, p, new THREE.Vector3(n.nx, 0, n.nz), 6);
        });
        if (lost.length) changed(wall.body, wall, lost.length);
      }
      wall.pieces.forEach(function (p) {
        if (p.detached || p.removed || p.slot === undefined) return;
        if (deformation.advancePiece(p, dt)) bent(wall, p);
      });
    });
    var pos = RC.car.state.pos, closest = 54, next;
    nearby.forEach(function (wall) {
      var body = wall.body;
      if (wall.batch || !body.parent || !body.userData.size) return;
      var d = Math.hypot(pos.x - body.position.x, pos.z - body.position.z);
      if (!wall.ready && d < closest) { closest = d; next = wall; }
      if (wall.faces && d > 70) restore(wall);
    });
    if (next) advance(next, performance.now() + 2);
  }

  /* A piece let go by its falling wall: it starts where it was. */
  function release(wall, p, low) {
    var n = p.face, odd = Math.sin(12.9 * p.col + 78.2 * p.row + 3.1 * p.face.i);
    var out = 0.3 + Math.abs(odd) * 2.6;
    var other = Math.sin(39.3 * p.col + 11.7 * p.row);
    p.rest = Math.abs(other) * 0.45;          /* m, how high in the heap it may lie */
    p.tilt = other * 0.5;
    p.detached = p.shard = true;
    p.velocity = new THREE.Vector3(n.nx * out + n.nz * odd * 0.5, odd * 0.4,
      n.nz * out + n.nx * odd * 0.5);
    p.spin = new THREE.Vector3(n.nz * 3 * odd, odd * 2, -n.nx * 3 * odd);
    if (RC.models.structuralDeformation) {
      p.wait = Math.max(0, p.center.y - low) * 0.06 + RC.models.structuralDeformation.releaseDelay(p) + Math.abs(odd) * 0.08;
    } else p.wait = Math.max(0, p.center.y - low) * 0.09 + Math.abs(odd) * 0.12;
    wall.moving.push(p);
  }

  // When a storey falls the collapse system takes its remaining skin: the
  // loose pieces of the lost bay come down with it.
  function collapse(body, down) {
    var wall = walls.get(body);
    if (!wall) return;
    if (RC.models.structuralDeformation) RC.models.structuralDeformation.measurePieces(wall.pieces);
    wall.pieces.forEach(function (p) {
      if (p.detached || p.removed) return;
      var at = body.localToWorld(p.center.clone());
      if (!down(body, at.x, at.z)) return;
      expose(wall, p);
      p.links.forEach(function (l) { l.bond.strength = 0; });
      release(wall, p, 0);
      p.removed = true;
    });
  }

  var MOST = 700;               /* pieces of wall one fall may let go */

  /* Is (u, y) inside the triangle of three [u, y] corners? */
  function within(u, y, a, b, c) {
    function side(p, q) { return (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (u - p[0]); }
    var x = side(a, b), z = side(b, c), w = side(c, a);
    return (x >= 0 && z >= 0 && w >= 0) || (x <= 0 && z <= 0 && w <= 0);
  }

  /* The outer wall of a falling storey, broken up: group holds what was cut
     from the building. Its flat wall is taken out of there and comes down as
     separate bricks or boards, each from its own place; windows stay holes,
     and frames and trim fall as before. low is the height it breaks at. */
  /* What a texture shows on average: most walls get their colour from the
     picture on them, and the material alone is white. */
  var means = new WeakMap();
  function mean(map) {
    var image = map && map.image;
    if (!image || typeof document === 'undefined') return null;
    if (!means.has(map)) {
      var canvas = document.createElement('canvas');
      canvas.width = canvas.height = 16;
      var g = canvas.getContext('2d', { willReadFrequently: true }), sum = [0, 0, 0];
      g.drawImage(image, 0, 0, 16, 16);
      var data = g.getImageData(0, 0, 16, 16).data;
      for (var i = 0; i < data.length; i += 4) {
        for (var k = 0; k < 3; k++) sum[k] += data[i + k] / 255 / 256;
      }
      means.set(map, new THREE.Color(sum[0], sum[1], sum[2]).convertSRGBToLinear());
    }
    return means.get(map);
  }

  function shatter(body, group, low, timber) {
    register(body, timber);
    var wall = walls.get(body), faces = outline(body);
    timber = wall.timber;         /* what the house says it is clad in */
    group.updateMatrixWorld(true);
    body.updateWorldMatrix(true, false);
    var toBody = body.matrixWorld.clone().invert(), found = [];
    var v = new THREE.Vector3(), area = 0;
    group.children.forEach(function (mesh) {
      var geo = mesh.geometry, pos = geo.attributes.position, colour = geo.attributes.color;
      var material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (!pos || material.transparent) return;
      var to = toBody.clone().multiply(mesh.matrixWorld), index = geo.index, kept = [];
      var count = index ? index.count : pos.count;
      for (var i = 0; i < count; i += 3) {
        var ids = [0, 1, 2].map(function (k) { return index ? index.getX(i + k) : i + k; });
        var tri = ids.map(function (n) { return v.fromBufferAttribute(pos, n).applyMatrix4(to).toArray(); });
        var face = faces.find(function (f) {
          return tri.every(function (p) {
            var u = (p[f.axis] - f.start) * f.sign;
            return Math.abs(p[2 - f.axis] - f.plane) < 0.05 && u > -0.05 && u < f.length + 0.05;
          });
        });
        if (!face) { kept.push(ids[0], ids[1], ids[2]); continue; }
        var flat = tri.map(function (p) { return [(p[face.axis] - face.start) * face.sign, p[1]]; });
        area += Math.abs((flat[1][0] - flat[0][0]) * (flat[2][1] - flat[0][1]) -
          (flat[2][0] - flat[0][0]) * (flat[1][1] - flat[0][1])) / 2;
        var shade = material.color.clone(), picture = mean(material.map);
        if (picture) shade.multiply(picture);
        if (colour) shade.multiply(new THREE.Color().fromBufferAttribute(colour, ids[0]));
        found.push({ face: face, flat: flat, colour: shade });
      }
      if (!count || kept.length === count) return;
      geo.setIndex(kept);
      geo.clearGroups();
      if (Array.isArray(mesh.material)) mesh.material = material;
    });
    var wide = timber ? 1.1 : 0.5, high = timber ? 0.2 : 0.25;
    var grow = Math.max(1, Math.sqrt(area / (MOST * wide * high)));
    wide *= grow;
    high *= grow;
    var cells = new Map();
    found.forEach(function (t) {
      var us = t.flat.map(function (p) { return p[0]; }), ys = t.flat.map(function (p) { return p[1]; });
      var last = Math.floor(Math.max.apply(null, ys) / high);
      for (var row = Math.floor(Math.min.apply(null, ys) / high); row <= last; row++) {
        var y = (row + 0.5) * high, shift = row % 2 ? wide / 2 : 0;
        /* the loose ground courses are pieces already */
        if (y < low || (wall.pieces.size && y < 1.65)) continue;
        var end = Math.floor((Math.max.apply(null, us) + shift) / wide);
        for (var col = Math.floor((Math.min.apply(null, us) + shift) / wide); col <= end; col++) {
          var u = (col + 0.5) * wide - shift, key = t.face.i + '/' + row + '/' + col;
          if (cells.has(key) || !within(u, y, t.flat[0], t.flat[1], t.flat[2])) continue;
          cells.set(key, { face: t.face, u: u, y: y, row: row, col: col, colour: t.colour });
        }
      }
    });
    var made = 0;
    cells.forEach(function (c) {
      if (made >= MOST) return;
      var f = c.face, out = f.nx || f.nz, along = f.start + c.u * f.sign;
      var across = f.plane - out * depth / 2;
      var p = { id: 'fall/' + c.row + '/' + c.col, face: f, row: c.row, col: c.col, links: [], spans: [],
        damage: 1, center: new THREE.Vector3(f.axis ? across : along, c.y, f.axis ? along : across),
        size: new THREE.Vector3(f.axis ? depth : wide, high, f.axis ? wide : depth), colour: c.colour };
      expose(wall, p);
      tint.copy(c.colour).multiplyScalar(0.7 + 0.04 * (Math.abs(c.col * 3 + c.row) % 5));
      var turn = Math.abs(c.col * 5 + c.row * 3) % 7;
      /* a third of the chunks show the brick under the paint or render */
      if (!timber && turn < 2) tint.lerp(new THREE.Color(0x8c402a), 0.75);
      wall.batch.setColorAt(p.slot, tint);
      release(wall, p, low);
      /* and they break unevenly */
      p.size.y *= 0.8 + turn * 0.03;
      p.size[f.axis ? 'z' : 'x'] *= 0.62 + turn * 0.063;
      made++;
    });
    return made;
  }

  function restoreBody(body) {
    var wall = walls.get(body);
    if (wall && (wall.faces || wall.batch)) restore(wall);
  }

  function clear() {
    nearby.forEach(function (wall) { if (wall.faces || wall.batch) restore(wall); });
    active.length = 0;
  }

  return { restore: restoreBody, register: register, strike: strike, punch: punch, update: update, clear: clear, collapse: collapse,
    shatter: shatter,
    pieces: function (body) { var wall = walls.get(body); return wall && wall.pieces; } };
})();
