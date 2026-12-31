/* Second signal head for the far side of a junction, clamped to a pole
 * low enough to be read from the stop line. Metres; the lamps face +Z.
 * Origin on the axis of the pole, level with the middle of the head.
 *
 *   RC.models.farSignal(color)        -> THREE.Group, color 'red' (default),
 *                                        'yellow', 'green' or null for dark
 *   RC.models.farSignal.show(g, color)   changes the lit lamp
 *
 * Head, lens and lamp look come from trafficlights.js, so both heads stay
 * alike: load that file first. Built once at load; every clone shares the
 * geometry and the materials, so never dispose or change those for one
 * signal. Children: 'far-signal' (head and bracket, one mesh) and
 * 'signal-red', 'signal-yellow', 'signal-green'. userData.size is x, z,
 * height; the pole itself is not included. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.farSignal = (function () {
  'use strict';

  var COLORS = ['red', 'yellow', 'green'];
  var HEAD_Z = 0.46;                    /* middle of the head before the pole */
  var source = RC.models.trafficlights.trafficLight();
  var mast = source.children[0];
  var middle = source.getObjectByName('signal-yellow').position;
  var positions = [], normals = [], colors = [];

  /* The head hangs at the end of the arm: keep the triangles that lie
     wholly below the arm and out at the lamps. */
  (function () {
    var from = mast.geometry.attributes;
    var p = from.position, n = from.normal, c = from.color;
    for (var i = 0; i < p.count; i += 3) {
      var inside = true;
      for (var j = i; j < i + 3; j++) {
        if (Math.abs(p.getX(j) - middle.x) > 0.6 || Math.abs(p.getY(j) - middle.y) > 1) inside = false;
      }
      if (!inside) continue;
      for (j = i; j < i + 3; j++) {
        positions.push(p.getX(j) - middle.x, p.getY(j) - middle.y, p.getZ(j) + HEAD_Z);
        normals.push(n.getX(j), n.getY(j), n.getZ(j));
        colors.push(c.getX(j), c.getY(j), c.getZ(j));
      }
    }
  })();

  function add(geo, tint, y, z) {
    var g = geo.toNonIndexed(), color = new THREE.Color(tint);
    var p = g.attributes.position, n = g.attributes.normal;
    for (var i = 0; i < p.count; i++) {
      positions.push(p.getX(i), p.getY(i) + y, p.getZ(i) + z);
      normals.push(n.getX(i), n.getY(i), n.getZ(i));
      colors.push(color.r, color.g, color.b);
    }
    geo.dispose();
    g.dispose();
  }
  [-0.55, 0.55].forEach(function (y) {
    add(new THREE.CylinderGeometry(0.135, 0.135, 0.09, 16), 0x46515a, y, 0);
    add(new THREE.BoxGeometry(0.07, 0.07, 0.16), 0x87949e, y, 0.19);
  });

  var geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

  var template = new THREE.Group();
  template.name = 'farSignal';
  var body = new THREE.Mesh(geometry, mast.material);
  body.name = 'far-signal';
  body.castShadow = body.receiveShadow = true;
  template.add(body);
  var on = {}, off = {};
  COLORS.forEach(function (color) {
    var lamp = source.getObjectByName('signal-' + color);
    on[color] = lamp.material;
    off[color] = lamp.material.clone();
    on[color].emissiveIntensity = 1;
    off[color].emissiveIntensity = 0;
    var lens = new THREE.Mesh(lamp.geometry, off[color]);
    lens.name = lamp.name;
    lens.position.set(0, lamp.position.y - middle.y, lamp.position.z + HEAD_Z);
    template.add(lens);
  });
  geometry.computeBoundingBox();
  var size = geometry.boundingBox.getSize(new THREE.Vector3());
  template.userData.size = { x: size.x, z: size.z, height: size.y };

  function show(signal, color) {
    COLORS.forEach(function (c) {
      signal.getObjectByName('signal-' + c).material = c === color ? on[c] : off[c];
    });
  }

  function farSignal(color) {
    var signal = template.clone();
    show(signal, color === undefined ? 'red' : color);
    return signal;
  }
  farSignal.show = show;
  return farSignal;
})();
