/* Real Car — what a LAN game (session.js) shows: the friends walking about.
 *
 * RC.lanWorld = { init(), update(dt), avatar(id) -> { root, mode } or null }
 *
 * The host resolves on-foot movement. Motion owns the wire format and timing. */
window.RC = window.RC || {};
RC.lanWorld = (function () {
  'use strict';

  var COLOURS = { 1: '#2f6fd0', 2: '#d0452f', 3: '#2f9e55', 4: '#c9a11c' };   /* of the name tags */

  var avatars = {};            /* id -> what is drawn of a friend */
  var localJacket = null;

  /* All four seats use the same driver model. Recolour only the red
     fabric, never the shared driver material used outside this session. */
  function jacket(body, id) {
    var original = body.material, mat = original.clone();
    var colour = new THREE.Color(COLOURS[id]);
    mat.onBeforeCompile = function (shader) {
      original.onBeforeCompile.call(mat, shader);
      shader.uniforms.teamJacket = { value: colour };
      shader.fragmentShader = 'uniform vec3 teamJacket;\n' + shader.fragmentShader.replace(
        '#include <color_fragment>', '#include <color_fragment>\n' +
        'if (diffuseColor.r > 2.4 * diffuseColor.g && diffuseColor.b > diffuseColor.g && diffuseColor.r > 0.035)' +
        ' diffuseColor.rgb = teamJacket * (diffuseColor.r * 2.0);');
    };
    mat.customProgramCacheKey = function () { return 'lan-jacket'; };
    body.material = mat;
    return function () { body.material = original; mat.dispose(); };
  }

  /* the plate over a friend's head: the letters shrink for a long name, then are cut */
  function paint(c, id) {
    var g = c.getContext('2d');
    var text = RC.lanNames.of(id), size = 32, room = 220;
    function font() { g.font = 'bold ' + size + 'px sans-serif'; }
    for (font(); size > 24 && g.measureText(text).width > room; size--) font();
    for (var letters = Array.from(text); g.measureText(text).width > room; ) {
      letters.pop();
      text = letters.join('').trim() + '…';
    }
    var wide = Math.max(200, Math.ceil(g.measureText(text).width) + 36), left = 128 - wide / 2;
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = 'rgba(9,17,27,0.75)';
    g.fillRect(left, 8, wide, 48);
    g.fillStyle = COLOURS[id];
    g.fillRect(left, 8, 12, 48);
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 134, 33);
  }

  function tag(id) {
    var c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    paint(c, id);
    var map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    var s = new THREE.Sprite(new THREE.SpriteMaterial({ map: map, transparent: true, depthWrite: false }));
    s.scale.set(1.1, 0.275, 1);
    return s;
  }

  /* the same figure, made the same way, as each sees of himself (player.js) */
  function figure() {
    var src = null;
    RC.models.characters.driver().traverse(function (o) { if (o.isMesh && !src) src = o; });
    var made = RC.models.characters.skin(src, 'driver');
    made.skinned.frustumCulled = false;
    made.skinned.castShadow = made.skinned.receiveShadow = true;
    made.pivot.position.y = -made.minY;
    var root = new THREE.Group();
    root.add(made.pivot);
    root.userData.size = made.size;
    root.scale.setScalar(1.68 / made.size.height);
    return { root: root, rig: made.rig };
  }

  function make(id) {
    var f = figure(), root = f.root, rig = f.rig;
    /* the camera looks past him, a bullet stops at him */
    root.userData.weaponTarget = 'person';
    root.userData.lanSeat = id;          /* the host judges what hits him */
    var label = tag(id), shadow = RC.player.makeContactShadow(0.9);
    root.visible = label.visible = shadow.visible = false;
    RC.core.scene.add(root, label, shadow);
    rig.gait = RC.gait.make(rig, root);
    return { root: root, gait: rig.gait, climb: RC.models.bedStep.make(rig, root),
      crouch: RC.models.playerCrouch(rig, root), fight: RC.fightPoses.make(rig, root), rig: rig, fall: null,
      restore: jacket(rig.body, id), label: label, shadow: shadow, trail: [], mode: 1 };
  }

  function remove(id) {
    var a = avatars[id];
    if (!a) return;
    delete avatars[id];
    a.restore();
    RC.core.scene.remove(a.root);
    a.root.traverse(function (o) { if (o.isSkinnedMesh) { o.skeleton.dispose(); o.geometry.dispose(); } });
    RC.core.scene.remove(a.label, a.shadow);
    a.label.material.map.dispose();
    a.label.material.dispose();
    a.shadow.geometry.dispose();
    a.shadow.material.dispose();
  }

  function moved(d, id) {
    var a = avatars[id] || (avatars[id] = make(id));
    d.at = performance.now();
    a.trail.push(d);
    if (a.trail.length > 20) a.trail.shift();
  }

  function show(a, dt) {
    var p = RC.lanMotion.sample(a.trail);
    a.mode = p.m;
    a.root.visible = a.label.visible = a.shadow.visible = p.m === 1;
    if (!p.m) return;
    a.fight.restore();
    if (a.fall) {
      /* the dead stay down: stop short of getting up */
      if (RC.player.fallOn(a.fall, a.dead ? Math.min(dt, Math.max(0, 1.3 - a.fall.t)) : dt)) {
        var floor = RC.car.groundHeight(p.x, p.z);
        a.crouch.restore();
        RC.player.layFall(a.fall, a.root, a.rig, p.x, floor, p.z);
        a.shadow.position.set(p.x, floor + 0.015, p.z);
        a.label.position.set(p.x, floor + 1.2, p.z);
        return;
      }
      a.fall = null;
      a.root.rotation.set(0, p.h, 0, 'XYZ');
      a.rig.armR.parent.rotation.x = a.rig.armL.rotation.z = a.rig.armR.rotation.z = 0;
      a.gait.rest();
    }
    var speed = Math.hypot(p.x - a.root.position.x, p.z - a.root.position.z) / Math.max(dt, 0.001);
    a.root.position.set(p.x, p.y, p.z);
    a.root.rotation.y = p.h;
    a.shadow.position.set(p.x, p.y + 0.015, p.z);
    a.crouch.restore();
    var ground = function () { return p.y; };
    a.gait.step(dt, p.x, p.y, p.z, p.h, ground);
    var stair = RC.homes.stairAt(p.x, p.z, p.y);
    if (stair || a.climb.active) a.climb.step(dt, p.x, p.y, p.z, p.h, ground, null, stair);
    a.crouch.update(dt, { down: !!(p.pose & 2), peek: !!(p.pose & 4),
      lean: p.pose & 8 ? -1 : p.pose & 16 ? 1 : 0, speed: speed });
    a.fight.update(dt);
    a.label.position.set(p.x, p.y + 2.05 - 0.5 * a.crouch.amount, p.z);
  }

  function update(dt) {
    if (!RC.lan.id) return;
    if (!localJacket && RC.player.body) localJacket = jacket(RC.player.body.rig.body, RC.lan.id);
    var state = RC.app.getState();
    if (state !== 'menu' && state !== 'intro') RC.lanMotion.update(dt);
    if (state === 'play') { RC.lanPopulation.update(dt); RC.lanFoot.update(dt); }
    if (state !== 'menu' && state !== 'intro') RC.lanCombat.update(dt);
    if (state !== 'menu' && state !== 'intro') RC.lanVehicles.update(dt);
    if (state !== 'menu' && state !== 'intro') RC.lanAircraft.update(dt);
    if (state !== 'menu' && state !== 'intro') RC.lanState.update(dt);
    for (var id in avatars) if (avatars[id].trail.length) show(avatars[id], dt);
  }

  /* A guest arrives on foot beside the host. */
  function arrive(d) {
    var ps = RC.player.state;
    if (ps.mode === 'driving') {
      RC.car.state.speed = 0;
      RC.lanVehicles.park();
      RC.player.exit();
    }
    RC.player.place(d, d.h);
  }

  function init() {
    var lan = RC.lan;
    RC.lanLobby.init();
    RC.lanNames.init();
    RC.lanNames.on(function (ids) {
      ids.forEach(function (id) {
        var a = avatars[id];
        if (!a) return;
        paint(a.label.material.map.image, id);
        a.label.material.map.needsUpdate = true;
      });
    });
    RC.lanMotion.init(moved, arrive);
    RC.lanPopulation.init();
    RC.lanState.init();
    RC.lanVehicles.init();
    RC.lanFoot.init();
    RC.lanCombat.init();
    RC.lanAircraft.init();
    RC.ammoCaches.init();
    lan.on('leave', remove);
    lan.on('end', function () {
      Object.keys(avatars).forEach(remove);
      if (localJacket) localJacket();
      localJacket = null;
    });
    lan.define('here', { valid: function (d) {
      return d && [d.x, d.z, d.h].every(function (v) { return typeof v === 'number' && Math.abs(v) <= 1500; }) ?
        { x: d.x, z: d.z, h: d.h } : null;
    } });
  }

  return { init: init, update: update, avatar: function (id) { return avatars[id] || null; } };
})();
