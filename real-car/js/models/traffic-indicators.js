/* Real Car — js/models/traffic-indicators.js: the turn indicators of the
 * traffic. The road cars' lamp pictures already have unlit amber lenses
 * (road-cars.js); what lights is a piece cut from exactly there, out of the
 * car's own front and rear lamps, so it fits every body. The other lamps are
 * left alone. A small glow round it carries it across a junction.
 *
 * RC.models.trafficIndicators = {
 *   update(v, now)   once a frame for a driving traffic car (traffic.js)
 *   sweep()          after all of them: a car not updated goes dark
 *   intend(v, side)  'left', 'right' or null: signal before the turn begins;
 *                    it ends with the turn
 *   side(v)          what it signals now: 'left', 'right' or null
 * } */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.trafficIndicators = (function () {
  'use strict';

  var RATE = 1.5;        /* flashes a second */
  var CORNER = 0.6;      /* radians: less of a change of course is a bend */
  var LIFT = 0.006;

  /* the amber lens in each lamp picture: x, y, width, height within it */
  var HEAD = { lampSedan: [208, 5, 43, 118], lampCruiser: [208, 5, 43, 118],
    lampVan: [208, 5, 43, 118], lampTruck: [208, 5, 43, 118] };
  var TAIL = { tailSedan: [87, 59, 66, 32], tailCruiser: [203, 5, 48, 86],
    tailVan: [5, 105, 118, 38], tailTruck: [5, 67, 118, 58] };

  var cut = new WeakMap();   /* a lamp geometry -> { left, right } or null */
  var lit = [], frame = 0, material = null, halo = null;

  /* a soft round spot, brightest in the middle */
  function haloMaterial() {
    var n = 32, data = new Uint8Array(n * n * 4);
    for (var i = 0; i < n * n; i++) {
      var d = Math.hypot(i % n - 15.5, Math.floor(i / n) - 15.5) / 15.5;
      data.set([255, 150, 20, Math.round(255 * Math.pow(Math.max(0, 1 - d), 2))], i * 4);
    }
    var map = new THREE.DataTexture(data, n, n);
    map.colorSpace = THREE.SRGBColorSpace;
    map.magFilter = map.minFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    return new THREE.SpriteMaterial({ map: map, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false });
  }

  /* what is left of the polygon on one side of uv[axis] = at */
  function clip(poly, axis, at, sign) {
    var out = [];
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i], b = poly[(i + 1) % poly.length];
      var da = (a[6 + axis] - at) * sign, db = (b[6 + axis] - at) * sign;
      if (da >= 0) out.push(a);
      if (da >= 0 !== db >= 0) {
        var k = da / (da - db);
        out.push(a.map(function (v, j) { return v + (b[j] - v) * k; }));
      }
    }
    return out;
  }

  /* The parts of a geometry that show `lens` of the picture `art`, a little
     proud of it, as the two sides of the car. */
  function pieces(geometry, art, lens) {
    var S = RC.models.roadCars.SIZE, a = RC.models.roadCars.ART[art];
    var u0 = (a[0] + lens[0]) / S, u1 = (a[0] + lens[0] + lens[2]) / S;
    var v0 = 1 - (a[1] + lens[1] + lens[3]) / S, v1 = 1 - (a[1] + lens[1]) / S;
    var pos = geometry.attributes.position, nor = geometry.attributes.normal, uv = geometry.attributes.uv;
    var index = geometry.index, count = index ? index.count : pos.count;
    var out = { left: [], right: [], leftFacing: new THREE.Vector3(), rightFacing: new THREE.Vector3() };
    for (var i = 0; i + 2 < count; i += 3) {
      var poly = [0, 1, 2].map(function (c) {
        var n = index ? index.getX(i + c) : i + c;
        return [pos.getX(n), pos.getY(n), pos.getZ(n), nor.getX(n), nor.getY(n), nor.getZ(n),
          uv.getX(n), uv.getY(n)];
      });
      /* only triangles of this very picture */
      if (!poly.every(function (p) {
        return p[6] * S >= a[0] && p[6] * S <= a[0] + a[2] &&
          (1 - p[7]) * S >= a[1] && (1 - p[7]) * S <= a[1] + a[3];
      })) continue;
      poly = clip(clip(clip(clip(poly, 0, u0, 1), 0, u1, -1), 1, v0, 1), 1, v1, -1);
      for (var t = 1; t + 1 < poly.length; t++) {
        var tri = [poly[0], poly[t], poly[t + 1]];
        /* forward is -z, so the left of the car is -x */
        var side = tri[0][0] + tri[1][0] + tri[2][0] < 0 ? 'left' : 'right', list = out[side];
        tri.forEach(function (p) {
          out[side + 'Facing'].add(new THREE.Vector3(p[3], p[4], p[5]));
          list.push(p[0] + p[3] * LIFT, p[1] + p[4] * LIFT, p[2] + p[5] * LIFT);
        });
      }
    }
    return out;
  }

  function lensesOf(geometry, table) {
    var got = cut.get(geometry);
    if (got !== undefined) return got;
    got = null;
    /* the first picture it has: the small fog lamps come last in the table */
    Object.keys(table).some(function (art) {
      var found = pieces(geometry, art, table[art]);
      if (!found.left.length || !found.right.length) return false;
      got = {};
      ['left', 'right'].forEach(function (side) {
        var g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(found[side], 3));
        g.computeBoundingSphere();
        /* the glow stands off the lamp, the way it faces */
        g.userData.glow = g.boundingSphere.center.clone().addScaledVector(found[side + 'Facing'].normalize(), 0.06);
        got[side] = g;
      });
      return true;
    });
    cut.set(geometry, got);
    return got;
  }

  /* built the first time a car signals, and kept on it, dark */
  function lampsOf(mesh) {
    if (mesh.userData.indicators) return mesh.userData.indicators;
    var made = { left: [], right: [] }, sources = [];
    mesh.traverse(function (o) {
      if (o.isMesh && (o.name === 'body' || o.name === 'taillight') && o.geometry.attributes.uv) sources.push(o);
    });
    material = material || new THREE.MeshBasicMaterial({ color: 0xffa41c, toneMapped: false,
      side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
    sources.forEach(function (source) {
      var lenses = RC.models.roadCars && lensesOf(source.geometry, source.name === 'body' ? HEAD : TAIL);
      if (!lenses) return;
      ['left', 'right'].forEach(function (side) {
        var lamp = new THREE.Mesh(lenses[side], material);
        lamp.name = 'indicator-' + side;
        lamp.visible = false;
        lamp.raycast = function () {};      /* seen, never shot or walked into */
        var glow = new THREE.Sprite(halo = halo || haloMaterial());
        glow.position.copy(lenses[side].userData.glow);
        glow.scale.set(0.68, 0.68, 1);
        glow.raycast = function () {};
        lamp.add(glow);
        /* beside the lamp's mesh, not under it: the traffic's shared draws
           hide a body to draw it themselves (car-lod.js) */
        lamp.position.copy(source.position);
        lamp.quaternion.copy(source.quaternion);
        lamp.scale.copy(source.scale);
        source.parent.add(lamp);
        made[side].push(lamp);
      });
    });
    return (mesh.userData.indicators = made);
  }

  function angle(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }

  /* which way the curve the car is on takes it, from its ends */
  function ofTurn(t) {
    var inX = t.inX, inZ = t.inZ, outX = t.outX, outZ = t.outZ;
    if (inX === undefined) {
      inX = (t.c1x === undefined ? t.p1x : t.c1x) - t.p0x;
      inZ = (t.c1x === undefined ? t.p1z : t.c1z) - t.p0z;
      outX = t.p2x - (t.c2x === undefined ? t.p1x : t.c2x);
      outZ = t.p2z - (t.c2x === undefined ? t.p1z : t.c2z);
    }
    var turned = angle(Math.atan2(-outX, -outZ) - Math.atan2(-inX, -inZ));
    /* right-hand traffic turns round to the left */
    if (Math.abs(turned) > 2.6) return 'left';
    return turned > CORNER ? 'left' : turned < -CORNER ? 'right' : null;
  }

  /* A LAN guest has no curves, only where the host's cars head: signal
     while one swings round as sharply as at a corner. */
  function ofHeading(v, now) {
    var was = v.courseAt, h = v.h;
    v.courseAt = now;
    var rate = was === undefined || now <= was ? 0 : angle(h - v.course) / (now - was);
    v.course = h;
    /* eased, as pictures from the host come in steps */
    v.swing = (v.swing || 0) + (rate - (v.swing || 0)) * Math.min(1, (now - was || 0) * 8);
    if (v.speed < 1) return null;
    var enough = v.netSide ? 0.18 : 0.45;
    v.netSide = v.swing > enough ? 'left' : v.swing < -enough ? 'right' : null;
    return v.netSide;
  }

  function show(mesh, side, on) {
    var lamps = lampsOf(mesh);
    lamps.left.forEach(function (l) { l.visible = on && side === 'left'; });
    lamps.right.forEach(function (l) { l.visible = on && side === 'right'; });
  }

  function update(v, now) {
    var side = null;
    var working = !v.over && !v.driverOut && !v.skid && !v.mesh.userData.damaged;
    var curve = v.turn;
    /* what was asked for ends with the corner it was for */
    if (v.intentCurve && v.intentCurve !== curve) v.indicatorIntent = v.intentCurve = null;
    if (v.indicatorIntent && curve) v.intentCurve = curve;
    if (working) side = v.indicatorIntent || (curve ? ofTurn(curve) : v.net ? ofHeading(v, now) : null);
    var mesh = v.mesh;
    if (!side) {
      v.signal = null;
      return;
    }
    if (!v.signal || v.signal.side !== side) v.signal = { side: side, since: now };
    show(mesh, side, (now - v.signal.since) * RATE % 1 < 0.5);
    if (lit.indexOf(mesh) < 0) lit.push(mesh);
    mesh.userData.signalledIn = frame;
  }

  function sweep() {
    for (var i = lit.length - 1; i >= 0; i--) {
      if (lit[i].userData.signalledIn === frame) continue;
      show(lit[i], null, false);
      lit.splice(i, 1);
    }
    frame++;
  }

  return {
    update: update,
    sweep: sweep,
    intend: function (v, side) {
      v.indicatorIntent = side === 'left' || side === 'right' ? side : null;
      v.intentCurve = null;
    },
    side: function (v) { return v.signal ? v.signal.side : null; }
  };
})();
