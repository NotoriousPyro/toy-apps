/* Real Car — js/models/exhaust-tips.js: a hollow polished tip on the end of
 * every car's tailpipe, dark inside, under the rear bumper.
 *
 * RC.models.exhaustTips = { bake(part, kind, uv), mark(model, kind),
 *                           fit(car), outlets(car) }
 * bake     road-cars.js: into a body's own geometry, so no draw is added
 * mark     an empty 'exhaust-outlet' node at the mouth of each pipe, beside
 *          the body, so it leans, bounces and reverses with it
 * fit      the player's sedan, whose scanned body has no pipe: both at once
 * outlets  (car) -> [{ position, direction, radius }] in the world, for
 *          what comes out of them; none for a vehicle without tips */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.exhaustTips = (function () {
  'use strict';

  /* x of each pipe, height, z of its mouth (a little behind the body there,
     measured), radius, and how much dull pipe shows in front of the tip */
  function tip(x, y, end, radius, pipe) {
    return { x: x, y: y, end: end, radius: radius || 0.058, length: 0.18, pipe: pipe || 0.6 };
  }
  var CARS = {
    /* the player's: its mouth sits in a recess of the bumper (starter-body.js) */
    own: [tip(0.5, 0.32, 2.17, 0.056, 0.42)],
    sedan: [tip(0.52, 0.25, 2.25)],
    hatch: [tip(0.52, 0.25, 1.95)],
    coupe: [tip(-0.52, 0.25, 2.36, 0.068), tip(0.52, 0.25, 2.36, 0.068)],
    estate: [tip(0.52, 0.25, 2.49)],
    van: [tip(0.52, 0.25, 2.28, 0.064)],
    cruiser: [tip(0.52, 0.25, 2.33)]
  };
  var DEEP = 0.055;      /* m one can see into it */
  var SIDES = 14;

  /* [geometry, what it is: 'chrome', 'soot' inside, or 'pipe'] */
  function pieces(t) {
    var bore = t.radius * 0.8;
    function tube(radius, length, z) {
      return new THREE.CylinderGeometry(radius, radius, length, SIDES, 1, true)
        .rotateX(Math.PI / 2).translate(t.x, t.y, z);
    }
    /* seen from inside: wind the faces and normals the other way */
    function inward(g) {
      var index = g.index.array, n = g.attributes.normal.array, i, k;
      for (i = 0; i < index.length; i += 3) {
        k = index[i + 1];
        index[i + 1] = index[i + 2];
        index[i + 2] = k;
      }
      for (i = 0; i < n.length; i++) n[i] = -n[i];
      return g;
    }
    var list = [
      [tube(t.radius, t.length, t.end - t.length / 2), 'chrome'],
      [new THREE.RingGeometry(bore, t.radius, SIDES).translate(t.x, t.y, t.end), 'chrome'],
      [inward(tube(bore, DEEP, t.end - DEEP / 2)), 'soot'],
      [new THREE.CircleGeometry(bore, SIDES).translate(t.x, t.y, t.end - DEEP), 'soot']
    ];
    if (t.pipe) list.push([tube(t.radius * 0.72, t.pipe, t.end - t.length - t.pipe / 2), 'pipe']);
    return list;
  }

  /* every corner of every triangle, in order */
  function corners(kind, each) {
    (CARS[kind] || []).forEach(function (t) {
      pieces(t).forEach(function (piece) {
        var g = piece[0].toNonIndexed();
        var p = g.attributes.position.array, n = g.attributes.normal.array;
        for (var i = 0; i < p.length; i += 3) {
          each([p[i], p[i + 1], p[i + 2]], [n[i], n[i + 1], n[i + 2]], piece[1]);
        }
      });
    });
  }

  /* part: road-cars.js's, uv: the spot of a swatch in its atlas */
  function bake(part, kind, uv) {
    var swatch = { chrome: uv('chrome')(0, 0), soot: uv('under')(0, 0), pipe: uv('trim')(0, 0) };
    corners(kind, function (p, n, what) {
      part.pos.push(p[0], p[1], p[2]);
      part.nor.push(n[0], n[1], n[2]);
      var at = swatch[what];
      part.uv.push(at[0], at[1]);
    });
  }

  function mark(model, kind) {
    (CARS[kind] || []).forEach(function (t) {
      var node = new THREE.Object3D();
      node.name = 'exhaust-outlet';
      node.position.set(t.x, t.y, t.end);
      node.userData.radius = t.radius;
      model.add(node);
    });
  }

  var own = null;
  function fit(car) {
    if (!own) {
      var pos = [], nor = [], col = [];
      var paint = { chrome: new THREE.Color(0x9aa0a4), soot: new THREE.Color(0x050506),
        pipe: new THREE.Color(0x2c2a29) };
      corners('own', function (p, n, what) {
        var c = paint[what];
        pos.push(p[0], p[1], p[2]);
        nor.push(n[0], n[1], n[2]);
        col.push(c.r, c.g, c.b);
      });
      own = new THREE.BufferGeometry();
      own.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      own.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      own.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    }
    /* not fully metal: there is no sky to mirror, and it would go black */
    var mesh = new THREE.Mesh(own, new THREE.MeshStandardMaterial({
      vertexColors: true, metalness: 0.65, roughness: 0.3 }));
    mesh.name = 'exhaust-tips';
    car.add(mesh);
    mark(car, 'own');
  }

  function outlets(car) {
    var list = [];
    if (!car) return list;
    car.updateWorldMatrix(true, true);
    car.traverse(function (o) {
      if (o.name !== 'exhaust-outlet') return;
      list.push({ position: o.getWorldPosition(new THREE.Vector3()),
        direction: o.getWorldDirection(new THREE.Vector3()), radius: o.userData.radius });
    });
    return list;
  }

  return { bake: bake, mark: mark, fit: fit, outlets: outlets };
})();
