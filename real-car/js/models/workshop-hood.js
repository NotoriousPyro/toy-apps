/* Real Car — the driven car's own bonnet, lifted on its hinges at the scuttle
 * while the workshop looks at the engine, with its underside and two struts,
 * over js/models/workshop-engine.js. A bonnet torn off stays off, one that
 * hangs loose is lifted and let back as it was.
 *
 * RC.workshopHood.update(dt, car, wanted, parts)  every frame in the workshop
 *   car     the driven car's mesh
 *   wanted  true while the engine is what is looked at
 *   parts   { turbo, intercooler } fitted or on trial
 * RC.workshopHood.anchor(name) -> world Vector3 of that component, or null
 * RC.workshopHood.close()  shut at once and take everything away */
window.RC = window.RC || {};
RC.workshopHood = (function () {
  'use strict';

  var OPEN = 0.92;        /* rad */
  var TIME = 1.1;         /* s to lift or lower it */
  var now = null;

  function ease(t) { return t * t * (3 - 2 * t); }

  /* the opening and the bonnet's height over it, in the model's metres */
  function measure(pivot) {
    var points = [], v = new THREE.Vector3();
    pivot.children.forEach(function (mesh) {
      if (!mesh.isMesh) return;
      var at = mesh.geometry.attributes.position;
      for (var i = 0; i < at.count; i++) {
        v.fromBufferAttribute(at, i).add(mesh.position).add(pivot.position);
        points.push([v.x, v.y, v.z]);
      }
    });
    var half = 0, nose = Infinity, cowl = -Infinity;
    points.forEach(function (p) {
      half = Math.max(half, Math.abs(p[0]));
      nose = Math.min(nose, p[2]);
      cowl = Math.max(cowl, p[2]);
    });
    /* in slices from nose to cowl: the crown, and the outline's side edge,
       which a rounded nose draws in and lets down */
    var high = [], wide = [], low = [], n = 8;
    function slice(p) { return Math.round((p[2] - nose) / (cowl - nose) * n); }
    points.forEach(function (p) {
      var k = slice(p);
      if (!(high[k] >= p[1])) high[k] = p[1];
      if (!(wide[k] >= Math.abs(p[0]))) wide[k] = Math.abs(p[0]);
    });
    points.forEach(function (p) {
      var k = slice(p);
      if (Math.abs(p[0]) > wide[k] - 0.05 && !(low[k] >= p[1])) low[k] = p[1];
    });
    /* a slice without a corner takes the lower or narrower neighbour */
    function profile(list) {
      for (var k = 0; k <= n; k++) {
        if (list[k] !== undefined) continue;
        var a = k, b = k;
        while (a > 0 && list[a] === undefined) a--;
        while (b < n && list[b] === undefined) b++;
        list[k] = Math.min(list[a] === undefined ? Infinity : list[a], list[b] === undefined ? Infinity : list[b]);
      }
      return function (z) {
        var t = Math.max(0, Math.min(n, (z - nose) / (cowl - nose) * n)), i = Math.min(n - 1, Math.floor(t));
        return list[i] + (list[i + 1] - list[i]) * (t - i);
      };
    }
    var width = profile(wide);
    return { half: half - 0.015, nose: nose + 0.02, cowl: cowl - 0.01,
      top: profile(high), edge: profile(low),
      side: function (z) { return width(z) - 0.015; } };
  }

  /* the painted skin has one face: give it a pressed inner panel */
  function underside(pivot) {
    var group = new THREE.Group();
    group.name = 'hood-underside';
    var lining = RC.models.workshopEngine.material('paint').clone();
    lining.side = THREE.DoubleSide;
    pivot.children.slice().forEach(function (mesh) {
      if (!mesh.isMesh) return;
      var inner = new THREE.Mesh(mesh.geometry, lining);
      inner.position.copy(mesh.position);
      inner.position.y -= 0.012;
      group.add(inner);
    });
    pivot.add(group);
    return group;
  }

  function ribs(group, bay, pivot) {
    var felt = RC.models.workshopEngine.material('felt');
    var ribbing = RC.models.workshopEngine.material('black');
    function strip(material, x0, z0, x1, z1, wide, drop) {
      var a = new THREE.Vector3(x0, bay.top(z0) - drop, z0), b = new THREE.Vector3(x1, bay.top(z1) - drop, z1);
      var mesh = new THREE.Mesh(new THREE.BoxGeometry(wide, 0.012, a.distanceTo(b)), material);
      mesh.position.copy(a).add(b).multiplyScalar(0.5).sub(pivot.position);
      mesh.lookAt(mesh.position.clone().add(b.sub(a)));
      group.add(mesh);
    }
    var w = bay.half, n = bay.nose + 0.09, c = bay.cowl - 0.09, m = (n + c) / 2;
    [[n, m], [m, c]].forEach(function (run) {
      strip(felt, 0, run[0], 0, run[1], w * 1.5, 0.028);
      [-0.82, 0.82].forEach(function (u) { strip(ribbing, u * w, run[0], u * w, run[1], 0.07, 0.035); });
      strip(ribbing, -0.75 * w, run[0], 0.75 * w, run[1], 0.045, 0.04);
      strip(ribbing, 0.75 * w, run[0], -0.75 * w, run[1], 0.045, 0.04);
    });
    strip(ribbing, -0.82 * w, n, 0.82 * w, n, 0.07, 0.035);
    strip(ribbing, -0.82 * w, c, 0.82 * w, c, 0.07, 0.035);
    /* the striker that meets the latch */
    var latch = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.006, 6, 14),
      RC.models.workshopEngine.material('steel'));
    latch.position.set(0, bay.top(n) - 0.05, n).sub(pivot.position);
    group.add(latch);
  }

  function struts(model, bay) {
    var E = RC.models.workshopEngine;
    return [-1, 1].map(function (side) {
      var z = bay.cowl - (bay.cowl - bay.nose) * 0.3;
      var body = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1, 10), E.material('black'));
      var rod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1, 10), E.material('steel'));
      model.add(body, rod);
      var reach = bay.cowl - (bay.cowl - bay.nose) * 0.55;
      return { body: body, rod: rod,
        foot: new THREE.Vector3(side * (bay.half - 0.045), bay.top(z) - 0.14, z),
        head: new THREE.Vector3(side * (bay.half - 0.06), bay.top(reach) - 0.04, reach) };
    });
  }

  function lay(mesh, a, b) {
    var d = b.clone().sub(a), length = d.length();
    mesh.position.copy(a).addScaledVector(d, 0.5);
    mesh.scale.set(1, length, 1);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  }

  function pose() {
    var t = ease(now.t);
    if (now.pivot) now.pivot.rotation.x = now.was + (Math.max(now.was, OPEN) - now.was) * t;
    now.struts.forEach(function (s) {
      var head = s.head.clone().sub(now.pivot.position)
        .applyEuler(now.pivot.rotation).add(now.pivot.position);
      var middle = s.foot.clone().lerp(head, 0.55);
      lay(s.body, s.foot, middle);
      lay(s.rod, middle, head);
      s.body.visible = s.rod.visible = now.t > 0.05;
    });
  }

  function key(parts) { return (parts && parts.turbo ? 't' : '') + (parts && parts.intercooler ? 'i' : ''); }

  function fit(parts) {
    if (now.bay) remove(now.bay);
    now.bay = RC.models.workshopEngine.build(now.space, parts);
    now.key = key(parts);
    now.model.add(now.bay);
  }

  function remove(object) {
    object.parent.remove(object);
    object.traverse(function (o) { if (o.isMesh) o.geometry.dispose(); });
  }

  function start(car, parts) {
    var set = RC.car && RC.car.panels && RC.car.panels(car);
    if (!set || !set.hood) return;
    var pivot = set.hood.pivot;
    now = { car: car, pivot: pivot, model: pivot.parent, t: 0, was: pivot.rotation.x,
      space: measure(pivot), struts: [], hidden: [], lining: null };
    /* the plain block that shows behind a lost bonnet makes way */
    now.model.traverse(function (o) {
      if (o.name === 'engine-block' && o.visible) { o.visible = false; now.hidden.push(o); }
    });
    fit(parts);
    if (pivot.visible) {
      now.lining = underside(pivot);
      ribs(now.lining, now.space, pivot);
      now.struts = struts(now.model, now.space);
    }
  }

  function close() {
    if (!now) return;
    now.t = 0;
    now.pivot.rotation.x = now.was;
    if (now.lining) {
      now.pivot.remove(now.lining);
      now.lining.children[0].material.dispose();
      now.lining.children.forEach(function (o) {
        /* the skin's own geometry is the car's */
        if (o.geometry.parameters) o.geometry.dispose();
      });
    }
    now.struts.forEach(function (s) { remove(s.body); remove(s.rod); });
    now.hidden.forEach(function (o) { o.visible = true; });
    remove(now.bay);
    now = null;
  }

  function update(dt, car, wanted, parts) {
    if (now && now.car !== car) close();
    if (!now) {
      if (!wanted || !car) return;
      start(car, parts);
      if (!now) return;
    }
    if (key(parts) !== now.key && wanted) fit(parts);
    now.t = Math.max(0, Math.min(1, now.t + (wanted ? dt : -dt) / TIME));
    if (!wanted && now.t === 0) return close();
    pose();
  }

  function anchor(name) {
    var at = now && now.bay.userData.anchors[name];
    if (!at) return null;
    now.model.updateWorldMatrix(true, false);
    return now.model.localToWorld(at.clone());
  }

  return { update: update, close: close, anchor: anchor };
})();
