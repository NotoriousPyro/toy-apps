/* Real Car — what a LAN game (session.js) shows: the friends walking about.
 *
 * RC.lanWorld = { init(), update(dt), roundStarted(),
 *                avatar(id) -> { root, mode } or null,
 *                friends() -> [{ id, letter, colour, pos }],
 *                colour(id) -> the seat's jacket colour,
 *                figure() -> { root, rig } the figure every player is drawn as }
 *
 * The host resolves on-foot movement. Motion owns the wire format and timing.
 * A guest arrives on foot where the session placed him; one whose round has
 * not started yet keeps the spot until it has, and every seat after the
 * first starts his car in a slot of its own behind the start line, so no
 * two cars ever start in one another. */
window.RC = window.RC || {};
RC.lanWorld = (function () {
  'use strict';

  var COLOURS = { 1: '#2f6fd0', 2: '#d0452f', 3: '#2f9e55', 4: '#c9a11c' };   /* of the name tags */
  /* further seats of a dedicated city: hues as far apart as they come */
  function colourOf(id) {
    return COLOURS[id] || 'hsl(' + Math.round(id * 137.508) % 360 + ', 60%, 45%)';
  }

  var avatars = {};            /* id -> what is drawn of a friend */
  var FAR_OFF = 90;            /* m: beyond this a friend is not animated */
  var localJacket = null;
  var pending = null;          /* an arrival heard before the round started */

  /* All seats use the same driver model. Recolour only the red
     fabric, never the shared driver material used outside this session. */
  function jacket(body, id) {
    var original = body.material, mat = original.clone();
    var colour = new THREE.Color(colourOf(id));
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
    g.fillStyle = colourOf(id);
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
    dispose(a);
  }

  function dispose(a) {
    RC.lanArms.dispose(a);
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

  function stand(a, h) {
    a.fall = null;
    a.root.rotation.set(0, h, 0, 'XYZ');
    a.rig.armR.parent.rotation.x = a.rig.armL.rotation.z = a.rig.armR.rotation.z = 0;
    a.gait.rest();
  }

  /* Down and up again as the friend's own game has it (motion.js). The dead
     are combat.js's. */
  function knocked(a, p) {
    var down = !!(p.pose & 32);
    if (down === !!a.knocked || a.dead) return;
    a.knocked = down;
    if (down) {
      if (a.fall) return;                   /* a friend's blow floored them here already */
      var way = p.pose & 64 ? -1 : 1;       /* on his face: pushed forwards */
      a.fight.stop();
      a.fall = RC.player.fallFrom(way * Math.sin(p.h), way * Math.cos(p.h), p.h);
    } else if (a.fall) stand(a, p.h);
  }

  /* behind the wheel or in a passenger's seat, as the car stands */
  function seat(a, at, id, dt) {
    var mesh = at.mesh;
    if (a.in !== mesh) {
      var door = RC.models.vehicleAccess.get(mesh, -1);
      a.wheel = door ? door.seat.clone() : new THREE.Vector3(-0.4, 0.6, -0.1);
      a.in = mesh;
      /* the car's own cabin, so every seat has its real anchor */
      if (RC.models && RC.models.cabinOccupants) RC.models.cabinOccupants.fit(mesh);
    }
    mesh.updateMatrixWorld();
    a.root.visible = true;
    a.label.visible = a.shadow.visible = false;
    /* the driver: both hands on the wheel, as the front wheels stand */
    var front = (mesh.userData.wheels || []).find(function (w, i) {
      return w.userData.front === undefined ? i < 2 : w.userData.front;
    });
    if (!at.seat && RC.lanDriveBy.seat(a, id, mesh, front ? -front.rotation.y / 0.55 : 0, dt)) return;
    if (at.seat) {
      RC.lanDriveBy.leave(a);
      /* a passenger sits on his own seat's cushion, hands in his lap */
      var occ = RC.models && RC.models.cabinOccupants;
      var placed = occ && occ.place(mesh, at.seat);
      if (placed && RC.models.driveByArm) {
        RC.models.driveByArm.sit(a.root, a.rig, placed.frame, placed.point,
          null, null, null, placed.rim, placed.pedals);
        return;
      }
    }
    RC.models.driveByArm && RC.models.driveByArm.rest(a.rig);
    a.root.position.set(at.seat % 2 ? -a.wheel.x : a.wheel.x, a.wheel.y - 0.91,
      a.wheel.z + (at.seat > 1 ? 0.85 : 0.09)).applyMatrix4(mesh.matrixWorld);
    mesh.getWorldQuaternion(a.root.quaternion);
    /* the others rest their hands in their laps */
    limbs(a.rig, 1.88, -0.8, at.seat ? 0.3 : 0.85, at.seat ? 0.9 : 1.05);
  }

  function limbs(rig, leg, knee, arm, elbow) {
    ['L', 'R'].forEach(function (side) {
      rig['leg' + side].rotation.set(leg, 0, 0);
      rig['knee' + side].rotation.set(knee, 0, 0);
      rig['arm' + side].rotation.set(arm, 0, 0);
      rig['elbow' + side].rotation.set(elbow, 0, 0);
    });
  }

  function show(a, dt, id) {
    var p = RC.lanMotion.sample(a.trail);
    a.mode = p.m;
    var at = !p.m && RC.lanVehicles.sitting(id);
    if (at) { RC.lanArms.restore(a); a.crouch.restore(); return seat(a, at, id, dt); }
    if (a.in) {
      a.in = null;
      RC.lanDriveBy.leave(a);
      RC.models.driveByArm && RC.models.driveByArm.rest(a.rig);
      limbs(a.rig, 0, 0, 0, 0);
      a.root.rotation.set(0, p.h, 0);
      a.root.position.set(p.x, p.y, p.z);
      a.gait.rest();
    }
    a.root.visible = a.label.visible = a.shadow.visible = p.m === 1;
    if (!p.m) return;
    RC.lanArrest.restore(a);
    RC.lanArms.restore(a);
    a.fight.restore();
    knocked(a, p);
    if (a.fall) {
      /* the dead stay down: stop short of getting up */
      if (RC.player.fallOn(a.fall, a.dead ? Math.min(dt, Math.max(0, 1.3 - a.fall.t)) : dt)) {
        var floor = a.knocked ? p.y : RC.car.groundHeight(p.x, p.z);
        a.crouch.restore();
        RC.player.layFall(a.fall, a.root, a.rig, p.x, floor, p.z);
        a.shadow.position.set(p.x, floor + 0.015, p.z);
        a.label.position.set(p.x, floor + 1.2, p.z);
        return;
      }
      stand(a, p.h);
    }
    var speed = Math.hypot(p.x - a.root.position.x, p.z - a.root.position.z) / Math.max(dt, 0.001);
    a.root.position.set(p.x, p.y, p.z);
    a.root.rotation.y = p.h;
    a.shadow.position.set(p.x, p.y + 0.015, p.z);
    a.crouch.restore();
    /* one far off in a crowd: his legs are too small to see */
    var eye = RC.camera && RC.camera.camera;
    if (eye && eye.position.distanceTo(a.root.position) > FAR_OFF) {
      a.gait.rest();
      a.label.position.set(p.x, p.y + 2.05, p.z);
      return;
    }
    var ground = function () { return p.y; };
    a.gait.step(dt, p.x, p.y, p.z, p.h, ground);
    var stair = RC.homes.stairAt(p.x, p.z, p.y) ||
        RC.hospitalFloors && RC.hospitalFloors.stairAt && RC.hospitalFloors.stairAt(p.x, p.z, p.y);
    if (stair || a.climb.active) a.climb.step(dt, p.x, p.y, p.z, p.h, ground, null, stair);
    a.crouch.update(dt, { down: !!(p.pose & 2), peek: !!(p.pose & 4),
      lean: p.pose & 8 ? -1 : p.pose & 16 ? 1 : 0, speed: speed });
    a.fight.update(dt);
    if (!a.dead) RC.lanArms.show(a, a.root.userData.lanSeat, dt);
    a.label.position.set(p.x, p.y + 2.05 - 0.5 * a.crouch.amount, p.z);
    near(a, eye);
  }

  /* right in front of the camera a name plate would hide the street */
  function near(a, eye) {
    if (!eye) return;
    var k = Math.max(0.3, Math.min(1, eye.position.distanceTo(a.label.position) / 8));
    a.label.scale.set(1.1 * k, 0.275 * k, 1);
  }

  /* Through the windows of a car with friends in it they are seen, and so is
     he beside them, whom his own game otherwise leaves undrawn. */
  var me = null;               /* his own figure, for a shared car */

  function aboard() {
    var cars = [], mine = null;
    for (var id in avatars) if (avatars[id].in && cars.indexOf(avatars[id].in) < 0) cars.push(avatars[id].in);
    var at = cars.length && RC.lanVehicles.sitting(RC.lan.id);
    var seated = !!at && RC.camera.getMode() === 'cockpit';
    if (at && cars.indexOf(at.mesh) >= 0 && (!seated || RC.lanVehicles.riding !== null)) mine = at;
    if (mine) {
      if (!me) me = self();
      seat(me, mine);
      RC.lanPassengerCamera.head(me.rig, seated);
    } else if (me) me.root.visible = false;
    if (RC.lanGlass) RC.lanGlass.update(cars);
  }

  /* seen only: no shot is stopped by it, and the camera looks past it */
  function self() {
    var a = make(RC.lan.id);
    a.root.userData = { size: a.root.userData.size, ownPlayer: true };
    a.root.traverse(function (o) { o.raycast = function () {}; });
    return a;
  }

  function update(dt) {
    if (!RC.lan.id) return;
    if (!localJacket && RC.player.body) localJacket = jacket(RC.player.body.rig.body, RC.lan.id);
    var state = RC.app.getState();
    if (pending && state === 'play') { var d = pending; pending = null; arriveNow(d); }
    if (state !== 'menu' && state !== 'intro') RC.lanMotion.update(dt);
    if (state === 'play') { if (RC.lanTrafficEntry) RC.lanTrafficEntry.update(); if (RC.lanVehicleCondition) RC.lanVehicleCondition.update(dt); RC.lanPopulation.update(dt); RC.lanFoot.update(dt); RC.lanFalls.update(dt); }
    if (state !== 'menu' && state !== 'intro') RC.lanCombat.update(dt);
    if (state !== 'menu' && state !== 'intro' && RC.lanWounds) RC.lanWounds.update(dt);
    if (state !== 'menu' && state !== 'intro') RC.lanVehicles.update(dt);
    if (state !== 'menu' && state !== 'intro' && RC.lanTanks) RC.lanTanks.update(dt);
    if (state !== 'menu' && state !== 'intro') RC.lanAircraft.update(dt);
    if (state !== 'menu' && state !== 'intro') RC.lanState.update(dt);
    for (var id in avatars) if (avatars[id].trail.length) show(avatars[id], dt, Number(id));
    if (state !== 'menu' && state !== 'intro') RC.lanArrest.update(dt);
    aboard();
    if (state !== 'menu' && state !== 'intro') {
      RC.lanBikes.update(dt);
      if (RC.lanStandby) RC.lanStandby.update();
    }
  }

  /* where a friend is, as it is drawn here: on foot, in a car or an
     aircraft, else as last heard */
  function where(id) {
    var a = avatars[id];
    if (a && a.root.visible) return a.root.position;
    var mesh = RC.lanVehicles.meshOf(id) || RC.lanAircraft.meshOf(id);
    return mesh ? mesh.position : RC.lanMotion.player(id);
  }

  /* everybody else in the game, for the satnav (minimap-friends.js) */
  function friends() {
    if (!RC.lan || !RC.lan.id) return [];
    var initials = RC.lan.peers.map(function (id) {
      var name = RC.lanNames.of(id);
      return name === RC.lanNames.seat(id) ? '' : Array.from(name)[0].toUpperCase();
    });
    /* an initial that two share says nothing: their numbers then */
    return RC.lan.peers.map(function (id, i) {
      var own = initials[i] && initials.indexOf(initials[i]) === initials.lastIndexOf(initials[i]);
      return { id: id, colour: colourOf(id), pos: where(id), letter: own ? initials[i] : String(id) };
    }).filter(function (f) { return f.pos; });
  }

  /* A guest arrives on foot beside the host. One whose round has not started
   * yet keeps the spot: applied over the menu it would be overwritten by the
   * round start, which puts his car on the same fixed pose as everybody
   * else's. */
  function arrive(d) {
    var state = RC.app && typeof RC.app.getState === 'function' ? RC.app.getState() : 'play';
    if (state === 'menu' || state === 'intro') { pending = d; return; }
    arriveNow(d);
  }

  function arriveNow(d) {
    var ps = RC.player.state;
    if (ps.mode === 'driving') {
      RC.car.state.speed = 0;
      if (!slotTaken) RC.lanVehicles.park();
      slotTaken = false;
      RC.player.exit();
    }
    RC.player.place(d, d.h);
  }

  /* In a city every round would start every car on the same fixed pose, and
   * two cars in one another are pinned or flung apart. So a round that
   * starts in a session puts a seat after the first in the slot park() keeps
   * for him, behind the start line; an arrival on the way parks the car
   * itself, and then the round start leaves it alone. */
  var slotTaken = false;       /* the round start already parked the car */
  function roundStarted() {
    var lan = RC.lan;
    slotTaken = !pending && !!lan && lan.id >= 2 && RC.player.state.mode === 'driving';
    if (slotTaken) RC.lanVehicles.park();
  }

  function init() {
    var lan = RC.lan;
    RC.lanLobby.init();
    RC.lanNames.init();
    if (RC.lanPlayers) RC.lanPlayers.init();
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
    if (RC.lanVehicleCrew) RC.lanVehicleCrew.init();
    if (RC.lanTrafficEntry) RC.lanTrafficEntry.init();
    if (RC.lanVehicleCondition) RC.lanVehicleCondition.init();
    RC.lanArrest.init();
    RC.lanState.init();
    if (RC.lanMissions) RC.lanMissions.init();
    if (RC.gardenBoundaries) RC.gardenBoundaries.init();
    if (RC.farm) RC.farm.init();
    RC.lanVehicles.init();
    if (RC.lanAircraftContact) RC.lanAircraftContact.init();
    if (RC.lanRespray) RC.lanRespray.init();
    if (RC.lanStartAgain) RC.lanStartAgain.init();
    RC.lanFoot.init();
    RC.lanCombat.init();
    if (RC.lanWounds) RC.lanWounds.init();
    if (RC.lanTanks) RC.lanTanks.init();
    RC.lanBikes.init();
    if (RC.lanStandby) RC.lanStandby.init();
    if (RC.lanRespawn) RC.lanRespawn.init();
    RC.lanAircraft.init();
    RC.lanBunker.init();
    RC.lanFalls.init();
    if (RC.lanLoot) RC.lanLoot.init();
    RC.ammoCaches.init();
    if (RC.hostSpawn) RC.hostSpawn.init();
    if (RC.hostSpawnVehicles) RC.hostSpawnVehicles.init();
    lan.on('leave', remove);
    lan.on('end', function () {
      pending = null;
      slotTaken = false;
      Object.keys(avatars).forEach(remove);
      if (me) dispose(me);
      me = null;
      RC.lanGlass.update([]);
      if (localJacket) localJacket();
      localJacket = null;
    });
    lan.define('here', { valid: function (d) {
      return d && [d.x, d.z, d.h].every(function (v) { return typeof v === 'number' && Math.abs(v) <= 1500; }) ?
        { x: d.x, z: d.z, h: d.h } : null;
    } });
  }

return { init: init, update: update, roundStarted: roundStarted, friends: friends,
    colour: colourOf, figure: figure,
    avatar: function (id) { return avatars[id] || null; } };
})();
