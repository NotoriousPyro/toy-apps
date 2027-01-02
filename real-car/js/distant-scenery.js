/* Real Car — js/distant-scenery.js: what stands for a building or a tree
 * that reduced graphics no longer draws, so the town keeps its skyline.
 * All the walls are one mesh, all the pitched roofs another, the round
 * and the pointed crowns two more, each with one instance to a thing (a
 * tree's trunk is in the walls' mesh). An instance is written
 * only when its thing changes over.
 *
 * RC.distantScenery = { add(obj, tree) -> stand-in, show(standIn, yes),
 *                       detailed(yes), reset(), root }
 * scenery-quality.js decides when each is shown. */
window.RC = window.RC || {};
RC.distantScenery = (function () {
  'use strict';

  var all = [], meshes = null, root = null, built = 0;
  /* streamed trees on full graphics: one mesh to a kind, of those shown only */
  var canopies = null, detailed_ = true;
  var none = null;

  function add(obj, tree) {
    var stand = { obj: obj, tree: !!tree, shown: false, index: all.length };
    all.push(stand);
    return stand;
  }

  /* a picture made small, to read colours from */
  var pictures = new Map();
  function pictureOf(map) {
    if (!map || !map.image || typeof document === 'undefined') return null;
    var p = pictures.get(map);
    if (p === undefined) {
      try {
        var canvas = document.createElement('canvas');
        canvas.width = canvas.height = 128;
        var ctx = canvas.getContext('2d');
        ctx.drawImage(map.image, 0, 0, 128, 128);
        p = ctx.getImageData(0, 0, 128, 128).data;
      } catch (e) {
        p = null;           /* a picture that may not be read */
      }
      pictures.set(map, p);
    }
    return p;
  }

  /* walls from the upright faces, roof from those that look up, each by the
     area it has and the colour its picture shows there */
  function paint(obj) {
    var from = obj.isLOD && obj.levels.length ? obj.levels[obj.levels.length - 1].object : obj;
    var walls = [0, 0, 0, 0], roof = [0, 0, 0, 0];
    var a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), normal = new THREE.Vector3();
    var pixel = new THREE.Color();
    from.traverse(function (o) {
      var pos = o.isMesh && o.geometry.attributes.position;
      if (!pos) return;
      var geo = o.geometry, index = geo.index, uv = geo.attributes.uv, tint = geo.attributes.color;
      var count = index ? index.count : pos.count;
      var step = 3 * Math.max(1, Math.floor(count / 3 / 200));   /* enough of a fine one */
      var materials = [].concat(o.material), groups = geo.groups;
      o.updateMatrix();
      for (var i = 0; i + 2 < count; i += step) {
        var ia = index ? index.getX(i) : i, ib = index ? index.getX(i + 1) : i + 1,
          ic = index ? index.getX(i + 2) : i + 2;
        var material = materials[0];
        for (var g = 0; g < groups.length && materials.length > 1; g++) {
          if (i >= groups[g].start && i < groups[g].start + groups[g].count) material = materials[groups[g].materialIndex];
        }
        if (!material || material.transparent || material.visible === false) continue;
        a.fromBufferAttribute(pos, ia).applyMatrix4(o.matrix);
        b.fromBufferAttribute(pos, ib).applyMatrix4(o.matrix);
        c.fromBufferAttribute(pos, ic).applyMatrix4(o.matrix);
        normal.subVectors(c, b).cross(a.sub(b));
        var area = normal.length();
        if (!area) continue;
        var up = normal.y / area;
        if (up < -0.3) continue;
        var r = material.color ? material.color.r : 0.6, gr = material.color ? material.color.g : 0.6,
          bl = material.color ? material.color.b : 0.6;
        var picture = uv && pictureOf(material.map);
        if (picture) {
          /* several points of the face: one alone may be a window */
          var sum = [0, 0, 0], n = 0;
          for (var k = 0; k < 5; k++) {
            for (var l = 0; k + l < 5; l++, n++) {
              var wa = (k + 0.33) / 5.33, wb = (l + 0.33) / 5.33, wc = 1 - wa - wb;
              var u = uv.getX(ia) * wa + uv.getX(ib) * wb + uv.getX(ic) * wc,
                v = uv.getY(ia) * wa + uv.getY(ib) * wb + uv.getY(ic) * wc;
              u = (u % 1 + 1) % 1; v = (v % 1 + 1) % 1;
              if (material.map.flipY) v = 1 - v;
              var at = (Math.min(127, v * 128 | 0) * 128 + Math.min(127, u * 128 | 0)) * 4;
              pixel.setRGB(picture[at] / 255, picture[at + 1] / 255, picture[at + 2] / 255);
              if (pixel.convertSRGBToLinear) pixel.convertSRGBToLinear();
              sum[0] += pixel.r; sum[1] += pixel.g; sum[2] += pixel.b;
            }
          }
          r *= sum[0] / n; gr *= sum[1] / n; bl *= sum[2] / n;
        }
        if (tint && material.vertexColors) { r *= tint.getX(ia); gr *= tint.getY(ia); bl *= tint.getZ(ia); }
        var into = up > 0.3 ? roof : walls;
        into[0] += r * area; into[1] += gr * area; into[2] += bl * area; into[3] += area;
      }
    });
    function mix(s, other) {
      return s[3] ? new THREE.Color(s[0] / s[3], s[1] / s[3], s[2] / s[3]) : new THREE.Color(other);
    }
    return { walls: mix(walls, 0x9a8f84), roof: mix(roof, 0x55504c) };
  }

  function place(stand) {
    var obj = stand.obj;
    var real = obj.userData.detail && detailed_;
    if (obj.userData.detail) canopy(stand, stand.shown && real);
    var size = obj.userData.size || { x: 3, z: 3, height: 6 };
    var height = size.height || 6, at = obj.position, foot = obj.userData.detail ? at.y : 0;
    var turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), obj.rotation.y);
    function matrix(x, y, z, sx, sy, sz) {
      return stand.shown && !real ? new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), turn,
        new THREE.Vector3(sx, sy, sz)) : none;
    }
    var i = stand.index;
    if (stand.tree) {
      /* a trunk (in the walls' mesh) and a crown: pointed for a conifer */
      var wide = Math.min(size.x, size.z) * 0.4, pointed = /conifer|pine/.test(obj.name);
      meshes.walls.setMatrixAt(i, matrix(at.x, foot + height * 0.15, at.z, 0.4, height * 0.3, 0.4));
      meshes.crowns.setMatrixAt(i, pointed ? none : matrix(at.x, foot + height * 0.64, at.z, wide, height * 0.36, wide));
      meshes.points.setMatrixAt(i, pointed ? matrix(at.x, foot + height * 0.15, at.z, wide, height * 0.85, wide) : none);
      meshes.roofs.setMatrixAt(i, none);
    } else {
      /* a house has a pitched roof, the larger buildings a flat one. The size
         of a house tells its walls, the model how high the roof goes */
      var pitched = /house|home|barn/i.test(obj.name), top = pitched && stand.top || height;
      var eaves = !pitched ? height : height < top * 0.85 ? height : top * 0.7;
      meshes.walls.setMatrixAt(i, matrix(at.x, eaves / 2, at.z, size.x * 0.96, eaves, size.z * 0.96));
      meshes.crowns.setMatrixAt(i, none);
      meshes.points.setMatrixAt(i, none);
      meshes.roofs.setMatrixAt(i, pitched ?
        matrix(at.x, eaves, at.z, size.x, top - eaves, size.z) : none);
    }
    Object.keys(meshes).forEach(function (key) { meshes[key].instanceMatrix.needsUpdate = true; });
  }

  function canopy(stand, yes) {
    var obj = stand.obj, t = obj.userData.detail.template;
    var c = canopies[obj.userData.variant];
    if (!c) {
      var most = all.filter(function (s) { return s.obj.userData.variant === obj.userData.variant; }).length;
      var mesh = new THREE.InstancedMesh(t.geometry, t.material, most);
      mesh.name = 'distant-trees';
      mesh.userData.shared = true;
      mesh.frustumCulled = false;
      mesh.raycast = function () {};
      mesh.count = 0;
      root.add(mesh);
      c = canopies[obj.userData.variant] = { mesh: mesh, stands: [] };
    }
    var at = c.stands.indexOf(stand);
    if (yes === (at >= 0)) return;
    if (yes) {
      at = c.stands.push(stand) - 1;
      var turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), obj.rotation.y + t.turn);
      c.mesh.setMatrixAt(at, new THREE.Matrix4().compose(obj.position, turn, obj.scale));
    } else {
      /* the last takes the place of the one that goes */
      var end = c.stands.pop(), m = new THREE.Matrix4();
      if (end !== stand) {
        c.mesh.getMatrixAt(c.stands.length, m);
        c.mesh.setMatrixAt(at, m);
        c.stands[at] = end;
      }
    }
    c.mesh.count = c.stands.length;
    c.mesh.instanceMatrix.needsUpdate = true;
  }

  function detailed(yes) {
    if (detailed_ === !!yes) return;
    detailed_ = !!yes;
    if (root) all.forEach(function (stand) { if (stand.shown) place(stand); });
  }

  function build() {
    if (root) dispose();
    none = new THREE.Matrix4().makeScale(0, 0, 0);
    root = new THREE.Group();
    root.name = 'distant-scenery';
    var material = new THREE.MeshLambertMaterial();
    /* a gable roof over a unit square, its ridge along x */
    var roof = new THREE.CylinderGeometry(1, 1, 1, 3, 1).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2);
    roof.computeBoundingBox();
    var box = roof.boundingBox, s = box.getSize(new THREE.Vector3());
    roof.translate(0, -box.min.y, -(box.min.z + box.max.z) / 2).scale(1 / s.x, 1 / s.y, 1 / s.z);
    var count = all.length;
    canopies = [];
    meshes = {
      walls: new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, count),
      roofs: new THREE.InstancedMesh(roof, material, count),
      crowns: new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), material, count),
      points: new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 7).translate(0, 0.5, 0), material, count)
    };
    Object.keys(meshes).forEach(function (key) {
      var m = meshes[key];
      m.frustumCulled = false;
      m.raycast = function () {};
      for (var i = 0; i < count; i++) m.setMatrixAt(i, none);
      root.add(m);
    });
    var bark = new THREE.Color(0x4a3524);
    all.forEach(function (stand) {
      var colours = stand.obj.userData.detail ?
        { walls: RC.models.trees.colour(stand.obj.userData.variant), roof: RC.models.trees.colour(stand.obj.userData.variant) } :
        paint(stand.obj);
      var from = stand.obj.isLOD && stand.obj.levels.length ?
        stand.obj.levels[stand.obj.levels.length - 1].object : stand.obj;
      var top = new THREE.Box3().setFromObject(from).max.y - stand.obj.position.y;
      stand.top = top > 0 ? top : 0;
      if (stand.tree) {
        /* the greens of the tree itself */
        var green = colours.walls.clone().lerp(colours.roof, 0.6);
        meshes.crowns.setColorAt(stand.index, green);
        meshes.points.setColorAt(stand.index, green);
        meshes.walls.setColorAt(stand.index, bark);
        return;
      }
      meshes.walls.setColorAt(stand.index, colours.walls);
      meshes.roofs.setColorAt(stand.index, colours.roof);
    });
    /* in the world, so that whatever hides the town (the intro) hides these */
    (RC.core.scene.getObjectByName('world') || RC.core.scene).add(root);
    built = count;
    all.forEach(function (stand) { if (stand.shown) place(stand); });
  }

  function show(stand, yes) {
    if (stand.shown === !!yes) return;
    stand.shown = !!yes;
    if (built !== all.length) build();
    else place(stand);
  }

  function dispose() {
    if (root.parent) root.parent.remove(root);
    root.children.forEach(function (m) { if (!m.userData.shared) m.geometry.dispose(); else m.dispose(); });
    root.children[0].material.dispose();
    root = meshes = canopies = null;
    built = 0;
  }

  function reset() {
    if (root) dispose();
    all = [];
  }

  return { add: add, show: show, reset: reset, detailed: detailed, get root() { return root; } };
})();
