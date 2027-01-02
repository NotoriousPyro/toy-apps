/* Real Car — what the warhead's front does to the town: its walls give, out to
 * the distant streets windows burst, cars go over, fires and a scorch stay.
 * The rings of blast-effects.js leave the buildings to it.
 *
 * RC.warheadWave = { start(at, looks, age), update(dt), reset(), sweep(near),
 *                    blow(at, body), REACH, state }
 * looks: a LAN guest's share, what only shows; the harm comes from the host.
 * age: s since the blast, for a friend who joined after it.
 * blow: [radius, joules] the front puts on that building, for a city that
 * times the wave itself (lan-host/dedicated/).
 * Each blast keeps its own time, that of RC.warheadEffects.arrival. A frame
 * breaks what the fronts have reached, nearest first, for at most BUDGET; what
 * is left waits for the next one. state: one entry for each blast still at work. */
window.RC = window.RC || {};
RC.warheadWave = (function () {
  'use strict';

  var REACH = 520;              /* m: windows burst this far */
  var JOULES = 800000;          /* on a wall, fading to REACH */
  var WALLS = 260;              /* m: further off only the glass goes */
  var CORE = 0.5;               /* so much more on a wall at the centre, none at WALLS */
  var CENTRE = 2200000;         /* J on top at the middle, fading to NEAR */
  var NEAR = 70;                /* m: the rings of blast-effects.js, which hurt the cars */
  var CARS = [25, 170], MOST_OVER = 24;        /* where they go over */
  var DENTS = 340, DENT = 85, PUSH = 6;   /* m; health a car loses, fading to DENTS */
  var FIRES = 8, SCORCH = 68;   /* SCORCH: across, m */
  var BUDGET = 6;               /* ms a frame for breaking buildings */

  /* s: the scorch stays at least as long as building-restoration.js waits,
     and then takes this long to grow over */
  var HEALS = 300, FADES = 30;

  var blasts = [], fires = [];

  /* a building at the point of it that faces the blast */
  function facing(at, entry) {
    var nearest = null;
    entry.solids.forEach(function (o) {
      o.updateWorldMatrix(true, false);
      var size = o.userData.size, p = o.worldToLocal(new THREE.Vector3(at.x, at.y, at.z));
      p.set(Math.max(-size.x / 2, Math.min(size.x / 2, p.x)), 0,
        Math.max(-size.z / 2, Math.min(size.z / 2, p.z)));
      o.localToWorld(p);
      var d = Math.hypot(p.x - at.x, p.z - at.z);
      if (!nearest || d < nearest.d) nearest = { body: entry.body, x: p.x, z: p.z, d: d };
    });
    return nearest;
  }

  /* what the front puts on a wall d m out, the harder in the middle */
  function force(d) {
    var joules = d < WALLS ? JOULES * (1 + CORE * (1 - d / WALLS)) : 0;
    return joules + CENTRE * Math.max(0, 1 - d / NEAR);
  }

  function blow(at, body) {
    return [REACH, force(facing(at, RC.buildingRegistry.of(body)).d)];
  }

  /* the buildings the front will reach, nearest first */
  function streets(at) {
    var registry = RC.buildingRegistry, found = [];
    if (!registry) return found;
    registry.near(at, REACH).forEach(function (entry) {
      var nearest = facing(at, entry);
      if (nearest.d < REACH) found.push(nearest);
    });
    return found.sort(function (a, b) { return a.d - b.d; });
  }

  /* the oldest fire makes room, so that the latest blast has its own */
  function burn(x, z) {
    var fx = RC.carFirefx;
    if (!fx) return false;
    var fire = fx.ignite({ x: x, y: RC.car.groundHeight(x, z), z: z }, { size: 3.5, spread: 1 });
    if (!fire) return false;
    RC.core.scene.add(fire.group);
    fires.push(fire);
    if (fires.length > FIRES) snuff(fires.shift());
    return true;
  }

  function snuff(fire) {
    RC.core.scene.remove(fire.group);
    RC.carFirefx.remove(fire);
  }

  /* The wave at one building: its walls take the blow, the harder in the
     middle, and now and then it catches fire. */
  function strike(blast, b) {
    var at = blast.at;
    if (!blast.looks) RC.buildingDamage.blast(at, REACH, force(b.d), null, [b.body]);
    if (blast.struck++ % 6 !== 1 || blast.lit >= FIRES) return;
    var ux = (at.x - b.x) / (b.d || 1), uz = (at.z - b.z) / (b.d || 1);
    if (burn(b.x + ux * 1.2, b.z + uz * 1.2)) blast.lit++;
  }

  /* the blast whose next building has waited longest, or none is due */
  function due() {
    var found = null, longest = 0;
    blasts.forEach(function (blast) {
      var next = blast.queue[0];
      if (!next) return;
      var waited = blast.t - RC.warheadEffects.arrival(next.d);
      if (waited >= 0 && (!found || waited > longest)) { found = blast; longest = waited; }
    });
    return found;
  }

  function breakDue() {
    if (!due()) return;
    function work(until) {
      var blast;
      while ((blast = due())) {
        strike(blast, blast.queue.shift());
        if (performance.now() >= until) return;
      }
    }
    if (RC.frameBudget) RC.frameBudget.run(BUDGET, work);
    else work(performance.now() + BUDGET);
  }

  /* Cars the front has passed between from and to: those it takes side-on go
     over, away from the blast. One on its way somewhere catches fire too, so
     that it does not drive on lying down. */
  function cars(blast, from, to) {
    var at = blast.at, traffic = RC.traffic || {};
    var driving = RC.player && RC.player.state && RC.player.state.mode !== 'foot' && RC.car.mesh;
    [traffic.vehicles, traffic.wrecks, RC.player && RC.player.props].forEach(function (list, kind) {
      (list || []).slice().forEach(function (v) {
        var mesh = v && v.mesh;
        if (!mesh || !mesh.parent || mesh === driving || blast.over >= MOST_OVER) return;
        var dx = mesh.position.x - at.x, dz = mesh.position.z - at.z, d = Math.hypot(dx, dz);
        if (d < from || d >= to) return;
        var h = mesh.rotation.y, across = (dx * Math.cos(h) - dz * Math.sin(h)) / (d || 1);
        if (Math.abs(across) < 0.45 || !RC.vehicleRoll.topple(mesh, across > 0 ? 1 : -1)) return;
        blast.over++;
        if (!kind && RC.car.health) RC.car.health.damage(mesh, 10000);
      });
    });
  }

  /* Cars the front passes beyond the rings are hurt and shoved, the nearer
     ones enough to smoke. A LAN guest's machine does this to its own car
     only; the others are the host's. */
  function dent(blast, from, to) {
    var at = blast.at;
    function reached(p) {
      var d = Math.hypot(p.x - at.x, p.z - at.z);
      return d >= from && d < to && !RC.warheadImpact.spares(blast.life, p);
    }
    if (!blast.looks) {
      if (RC.car.blast) RC.car.blast(at, DENTS, to, DENT, PUSH, null, null, reached);
      return;
    }
    var mesh = RC.car.mesh;
    if (!RC.car.health || !mesh || !mesh.visible || !reached(mesh.position)) return;
    var d = Math.hypot(mesh.position.x - at.x, mesh.position.z - at.z);
    RC.car.health.damage(mesh, DENT * (1 - d / DENTS));
  }

  /* The scorch goes once no wall the wave took down is still down. */
  function heal(blast, dt) {
    if (!blast.scorch || blast.t < HEALS || blast.queue.length) return;
    if (blast.healing === undefined) {
      blast.wait = (blast.wait || 0) - dt;
      if (blast.wait > 0) return;
      blast.wait = 2;
      if (blast.hit.some(RC.buildingDamage.footprint)) return;
      blast.healing = 0;
    }
    blast.healing += dt;
    blast.scorch.material.opacity = Math.max(0, 1 - blast.healing / FADES);
    if (blast.healing >= FADES) unscorch(blast);
  }

  function scorched(at) {
    if (!RC.scorchMark) return null;
    var mark = new THREE.Mesh(new THREE.PlaneGeometry(SCORCH, SCORCH), new THREE.MeshBasicMaterial({
      map: RC.scorchMark.texture(), transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    mark.name = 'warhead-scorch';
    mark.rotation.x = -Math.PI / 2;
    mark.position.set(at.x, RC.car.groundHeight(at.x, at.z) + 0.03, at.z);
    mark.userData.weaponEffect = true;
    mark.raycast = function () {};
    RC.core.scene.add(mark);
    return mark;
  }

  function unscorch(blast) {
    if (!blast.scorch) return;
    RC.core.scene.remove(blast.scorch);
    blast.scorch.geometry.dispose();
    blast.scorch.material.dispose();
    blast.scorch = null;
  }

  function start(at, looks, age) {
    var blast = { at: { x: at.x, y: at.y, z: at.z }, looks: !!looks, t: age || 0, late: age >= 1,
      life: RC.warheadImpact.life, front: 0, struck: 0, lit: 0, over: 0, queue: streets(at) };
    blast.hit = blast.queue.filter(function (b) { return b.d < WALLS; }).map(function (b) { return b.body; });
    blast.scorch = scorched(blast.at);
    blasts.push(blast);
  }

  function advance(blast, dt) {
    blast.t += dt;
    var front = RC.warheadEffects.frontAt(blast.t), from = blast.front;
    if (blast.late || from >= DENTS || front - from < 6) return;
    blast.front = front;
    if (front > NEAR) dent(blast, Math.max(from, NEAR), Math.min(front, DENTS));
    if (blast.looks) from = DENTS;       /* the rest is the host's */
    if (from < CARS[1]) cars(blast, Math.max(from, CARS[0]), Math.min(front, CARS[1]));
  }

  /* nothing left to break, to reach or to grow over */
  function done(blast) {
    return !blast.queue.length && !blast.scorch && (blast.late || blast.front >= DENTS);
  }

  function update(dt) {
    blasts.forEach(function (blast) { advance(blast, dt); });
    breakDue();
    blasts.forEach(function (blast) { heal(blast, dt); });
    blasts = blasts.filter(function (blast) { return !done(blast); });
  }

  function reset() {
    blasts.forEach(unscorch);
    blasts = [];
    fires.forEach(snuff);
    fires = [];
  }

  /* its fires where near(position) says so */
  function sweep(near) {
    fires = fires.filter(function (fire) {
      if (!near(fire.group.position)) return true;
      snuff(fire);
      return false;
    });
  }

  return { start: start, update: update, reset: reset, sweep: sweep, blow: blow, REACH: REACH,
    get state() {
      return blasts.map(function (b) { return { t: b.t, left: b.queue.length, struck: b.struck, over: b.over }; });
    } };
})();
