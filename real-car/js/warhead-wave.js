/* Real Car — what the warhead's front does beyond the rings of
 * blast-effects.js: windows burst and walls give along distant streets, cars
 * go over, people are thrown down, rubble and fires stay behind.
 *
 * RC.warheadWave = { start(at, looks, age), update(dt), reset(), state }
 * looks: a LAN guest's share, what only shows; the harm comes from the host.
 * age: s since the blast, for a friend who joined after it.
 * It keeps the time of RC.warheadEffects.arrival, and does one building a
 * frame, so no frame has to break a whole town. */
window.RC = window.RC || {};
RC.warheadWave = (function () {
  'use strict';

  var REACH = 520;              /* m: windows burst this far */
  var JOULES = 800000;          /* on a wall, fading to REACH */
  var WALLS = 260;              /* m: further off only the glass goes */
  var CORE = 0.5;               /* so much more on a wall at the centre, none at WALLS */
  var NEAR = 70;                /* m: inside, blast-effects.js throws people down */
  var CARS = [25, 170], MOST_OVER = 24;        /* where they go over */
  var DENTS = 340, DENT = 85, PUSH = 6;   /* m; health a car loses, fading to DENTS */
  var PEOPLE = 150, FIRES = 8, RUBBLE = 1600, SCORCH = 68;   /* SCORCH: across, m */

  /* s: the scorch stays at least as long as building-restoration.js waits,
     and then takes this long to grow over */
  var HEALS = 300, FADES = 30;

  var live = null, rubble = null, scorch = null, fires = [];

  /* the buildings, each with its distance and the spot nearest to the blast */
  function streets(at) {
    var damage = RC.buildingDamage, found = [];
    if (!damage) return found;
    RC.core.scene.updateMatrixWorld();
    RC.core.scene.traverse(function (o) {
      if (!damage.covers(o) || !o.userData.size) return;
      /* a house's levels of detail are the house */
      for (var up = o.parent; up; up = up.parent) if (damage.covers(up)) return;
      var size = o.userData.size, p = o.worldToLocal(new THREE.Vector3(at.x, at.y, at.z));
      p.set(Math.max(-size.x / 2, Math.min(size.x / 2, p.x)), 0,
        Math.max(-size.z / 2, Math.min(size.z / 2, p.z)));
      o.localToWorld(p);
      var d = Math.hypot(p.x - at.x, p.z - at.z);
      if (d < REACH) found.push({ o: o, x: p.x, z: p.z, d: d });
    });
    return found.sort(function (a, b) { return a.d - b.d; });
  }

  function random() {
    live.seed = live.seed * 16807 % 2147483647;
    return live.seed / 2147483647;
  }

  function build() {
    if (rubble) return;
    rubble = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(0.5),
      new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), RUBBLE);
    rubble.name = 'warhead-rubble';
    rubble.frustumCulled = false;
    rubble.raycast = function () {};
    rubble.userData.weaponEffect = true;
    rubble.count = 0;
    RC.core.scene.add(rubble);
  }

  /* one lasting piece on the ground: brick, timber, slate or glass */
  var GLASS = 0x9db8c0;
  var COLOURS = [0x7a4a38, 0x6b543c, 0x45474c, GLASS, 0x8c8880];
  function litter(x, z, size) {
    if (rubble.count >= live.most) return;
    var i = rubble.count++, m = new THREE.Matrix4(), q = new THREE.Quaternion();
    q.setFromEuler(new THREE.Euler(random() * 0.5, random() * 6.283, random() * 0.5));
    var colour = COLOURS[Math.floor(random() * COLOURS.length)];
    if (colour === GLASS) size = Math.min(size, 0.3);     /* it breaks small */
    rubble.setMatrixAt(i, m.compose(
      new THREE.Vector3(x, RC.car.groundHeight(x, z) + size * 0.12, z), q,
      new THREE.Vector3(size, size * 0.4, size * (0.4 + random()))));
    rubble.setColorAt(i, new THREE.Color(colour));
    rubble.instanceMatrix.needsUpdate = true;
    rubble.instanceColor.needsUpdate = true;
  }

  function burn(x, z) {
    var fx = RC.carFirefx;
    if (!fx || fires.length >= FIRES) return;
    var fire = fx.ignite({ x: x, y: RC.car.groundHeight(x, z), z: z }, { size: 3.5, spread: 1 });
    if (!fire) return;
    RC.core.scene.add(fire.group);
    fires.push(fire);
  }

  /* The wave at one building: its walls take the blow, and what it sheds
     lies in the street between it and the blast. Those in the rings of
     blast-effects.js get this on top of it, so the middle is flattened. */
  function strike(b) {
    var at = live.at;
    if (!live.looks) {
      var joules = b.d < WALLS ? JOULES * (1 + CORE * (1 - b.d / WALLS)) : 0;
      RC.buildingDamage.blast(at, REACH, joules, function (body) { return body === b.o; });
    }
    var ux = (at.x - b.x) / (b.d || 1), uz = (at.z - b.z) / (b.d || 1);
    for (var i = Math.round(16 * (1 - b.d / REACH)) + 5; i > 0; i--) {
      var out = 0.4 + random() * random() * 8, along = (random() - 0.5) * 9;
      litter(b.x + ux * out - uz * along, b.z + uz * out + ux * along, 0.15 + random() * random() * 0.8);
    }
    if (live.struck++ % 6 === 1) burn(b.x + ux * 1.2, b.z + uz * 1.2);
  }

  /* Cars the front has passed between from and to: those it takes side-on go
     over, away from the blast. One on its way somewhere catches fire too, so
     that it does not drive on lying down. */
  function cars(from, to) {
    var at = live.at, traffic = RC.traffic || {};
    var driving = RC.player && RC.player.state && RC.player.state.mode !== 'foot' && RC.car.mesh;
    [traffic.vehicles, traffic.wrecks, RC.player && RC.player.props].forEach(function (list, kind) {
      (list || []).slice().forEach(function (v) {
        var mesh = v && v.mesh;
        if (!mesh || !mesh.parent || mesh === driving || live.over >= MOST_OVER) return;
        var dx = mesh.position.x - at.x, dz = mesh.position.z - at.z, d = Math.hypot(dx, dz);
        if (d < from || d >= to) return;
        var h = mesh.rotation.y, across = (dx * Math.cos(h) - dz * Math.sin(h)) / (d || 1);
        if (Math.abs(across) < 0.45 || !RC.vehicleRoll.topple(mesh, across > 0 ? 1 : -1)) return;
        live.over++;
        if (!kind && RC.car.health) RC.car.health.damage(mesh, 10000);
      });
    });
  }

  /* Cars the front passes beyond the rings are hurt and shoved, the nearer
     ones enough to smoke. A LAN guest's machine does this to its own car
     only; the others are the host's. */
  function dent(from, to) {
    var at = live.at;
    function reached(p) {
      var d = Math.hypot(p.x - at.x, p.z - at.z);
      return d >= from && d < to;
    }
    if (!live.looks) {
      if (RC.car.blast) RC.car.blast(at, DENTS, to, DENT, PUSH, null, null, reached);
      return;
    }
    var mesh = RC.car.mesh;
    if (!RC.car.health || !mesh || !mesh.visible || !reached(mesh.position)) return;
    var d = Math.hypot(mesh.position.x - at.x, mesh.position.z - at.z);
    RC.car.health.damage(mesh, DENT * (1 - d / DENTS));
  }

  /* The scorch goes once no wall the wave took down is still down. */
  function heal(dt) {
    if (!scorch || live.t < HEALS || live.queue.length) return;
    if (live.healing === undefined) {
      live.wait = (live.wait || 0) - dt;
      if (live.wait > 0) return;
      live.wait = 2;
      var damage = RC.buildingDamage;
      if (live.hit.some(function (o) { return damage.footprint(damage.bodyOf(o)); })) return;
      live.healing = 0;
    }
    live.healing += dt;
    scorch.material.opacity = Math.max(0, 1 - live.healing / FADES);
    if (live.healing >= FADES) unscorch();
  }

  function unscorch() {
    if (!scorch) return;
    RC.core.scene.remove(scorch);
    scorch.geometry.dispose();
    scorch.material.dispose();
    scorch = null;
  }

  function start(at, looks, age) {
    reset();
    build();
    live = { at: { x: at.x, y: at.y, z: at.z }, looks: !!looks, t: age || 0, late: age >= 1, front: 0, seed: 11, struck: 0, over: 0,
      most: RC.effectsQuality ? Math.max(RUBBLE / 2, RC.effectsQuality.count(RUBBLE)) : RUBBLE,
      queue: streets(at) };
    live.hit = live.queue.filter(function (b) { return b.d < WALLS; }).map(function (b) { return b.o; });
    if (RC.scorchMark) {
      scorch = new THREE.Mesh(new THREE.PlaneGeometry(SCORCH, SCORCH), new THREE.MeshBasicMaterial({
        map: RC.scorchMark.texture(), transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
      scorch.name = 'warhead-scorch';
      scorch.rotation.x = -Math.PI / 2;
      scorch.position.set(at.x, RC.car.groundHeight(at.x, at.z) + 0.03, at.z);
      scorch.userData.weaponEffect = true;
      scorch.raycast = function () {};
      RC.core.scene.add(scorch);
    }
    for (var i = 0; i < 140; i++) {
      var a = random() * 6.283, out = 6 + random() * 55;
      litter(at.x + Math.cos(a) * out, at.z + Math.sin(a) * out, 0.2 + random() * random() * 1.3);
    }
  }

  function update(dt) {
    if (!live) return;
    var effects = RC.warheadEffects;
    live.t += dt;
    var front = effects.frontAt(live.t), from = live.front;
    if (!live.late && from < DENTS && front - from >= 6) {
      live.front = front;
      if (front > NEAR) dent(Math.max(from, NEAR), Math.min(front, DENTS));
      if (live.looks) from = DENTS;       /* the rest is the host's */
      if (from < CARS[1]) cars(Math.max(from, CARS[0]), Math.min(front, CARS[1]));
      /* blast-effects.js throws down those inside its rings */
      if (front > NEAR && from < PEOPLE && RC.pedestrians && RC.pedestrians.blast) {
        RC.pedestrians.blast(live.at.x, live.at.z, Math.min(front, PEOPLE), function (p) {
          return Math.hypot(p.x - live.at.x, p.z - live.at.z) >= Math.max(from, NEAR);
        });
      }
    }
    var next = live.queue[0];
    if (next && effects.arrival(next.d) <= live.t) strike(live.queue.shift());
    heal(dt);
  }

  function reset() {
    live = null;
    if (rubble) rubble.count = 0;
    unscorch();
    fires.forEach(function (fire) {
      RC.core.scene.remove(fire.group);
      RC.carFirefx.remove(fire);
    });
    fires = [];
  }

  /* its rubble and fires where near(position) says so */
  function sweep(near) {
    var m = new THREE.Matrix4(), at = new THREE.Vector3(), none = new THREE.Matrix4().makeScale(0, 0, 0);
    for (var i = 0; rubble && i < rubble.count; i++) {
      rubble.getMatrixAt(i, m);
      if (!near(at.setFromMatrixPosition(m))) continue;
      rubble.setMatrixAt(i, none);
      rubble.instanceMatrix.needsUpdate = true;
    }
    fires = fires.filter(function (fire) {
      if (!near(fire.group.position)) return true;
      RC.core.scene.remove(fire.group);
      RC.carFirefx.remove(fire);
      return false;
    });
  }

  return { start: start, update: update, reset: reset, sweep: sweep,
    get state() { return live && { t: live.t, left: live.queue.length, struck: live.struck, over: live.over }; } };
})();
