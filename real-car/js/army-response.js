/* The army at five stars: up to two tanks come along the roads from out of
   sight, take aim with a warning that leaves time to get away, and drive
   off once the chase is over. */
window.RC = window.RC || {};
RC.armyResponse = (function () {
  'use strict';

  var MOST = 2, FIRST = 6, NEXT = 14;          /* tanks; s until each sets out */
  var SPAWN_MIN = 110, SPAWN_MAX = 280;        /* m from him */
  var STAND = 30, RANGE = 85, CLOSE = 14;      /* m: stops, fires within, too near */
  var WARN = 2.4, RELOAD = 7;                  /* s of warning, s between */
  var units = [], wrecks = [], wait = FIRST, spare = null, banner = null, ring = null, shell = null;

  function flat(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }
  function wrap(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }

  function inView(p) {
    var cam = RC.camera && RC.camera.camera;
    if (!cam) return false;
    cam.updateMatrixWorld();
    var frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    return frustum.intersectsSphere(new THREE.Sphere(new THREE.Vector3(p.x, 1.5, p.z), 6));
  }

  /* The middle of a road he is not looking at, far enough off, not by another tank. */
  function spawnPlace(pp) {
    var graph = RC.world.graph, best = null, near = Infinity;
    graph.edges.forEach(function (e) {
      if (e['class'] === 'highway' || e['class'] === 'ramp') return;
      var a = graph.nodes[e.a], b = graph.nodes[e.b];
      var p = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
      var d = flat(p, pp);
      if (d < SPAWN_MIN || d > SPAWN_MAX || d >= near || inView(p)) return;
      if (units.some(function (u) { return flat(u.tank.state.pos, p) < 25; })) return;
      if (blocked(p, null)) return;
      best = p;
      near = d;
    });
    return best;
  }

  /* Would a tank's middle or a corner stand in something solid? */
  function blocked(pos, tank) {
    var points = [pos];
    if (tank) points = points.concat(tank.corners());
    var own = tank && tank.group.position;
    return RC.car.solidsNear(pos.x, pos.z, 7).some(function (o) {
      if (own && Math.hypot(o.x - own.x, o.z - own.z) < 1.5) return false;   /* itself */
      return points.some(function (p) {
        var dx = p.x - o.x, dz = p.z - o.z;
        return Math.abs(dx * o.cos - dz * o.sin) < o.hx && Math.abs(dx * o.sin + dz * o.cos) < o.hz;
      });
    });
  }

  /* The cars solidsNear leaves out: police, traffic, wrecks, the ones he left. */
  function cars() {
    var list = RC.core.scene.children.filter(function (o) { return o.name === 'police-cruiser'; });
    [RC.traffic && RC.traffic.vehicles, RC.traffic && RC.traffic.wrecks, RC.police.roadblocks,
      RC.player.props].forEach(function (group) {
      (group || []).forEach(function (v) { if (v.mesh) list.push(v.mesh); });
    });
    list = list.map(function (m) { return m.position; });
    list.push(RC.car.state.pos);
    return list;
  }

  /* Has the step from x, z brought the hull onto one of them? */
  function onCar(tank, x, z) {
    var s = tank.state, fx = -Math.sin(s.heading), fz = -Math.cos(s.heading);
    return cars().some(function (c) {
      var dx = c.x - s.pos.x, dz = c.z - s.pos.z;
      return Math.abs(dx * fz - dz * fx) < tank.bounds.halfWidth + 1.1 &&
        Math.abs(dx * fx + dz * fz) < tank.bounds.halfLength + 2.4 &&
        Math.hypot(dx, dz) < Math.hypot(c.x - x, c.z - z);
    });
  }

  function add(place, pp) {
    var tank = spare || RC.models.armyTank.create();
    spare = null;
    tank.state.pos.set(place.x, RC.car.groundHeight(place.x, place.z), place.z);
    tank.state.heading = Math.atan2(place.x - pp.x, place.z - pp.z);
    tank.state.speed = 0;
    tank.update(0);
    RC.core.scene.add(tank.group);
    RC.car.addDynamicStatic(tank.group);
    units.push({ tank: tank, route: [], replan: 0, back: 0, stuck: 0, reload: 3, aim: null,
      warn: 0, gone: 0 });
  }

  function remove(u) {
    if (u.aim) stopAim(u);
    RC.car.removeDynamicStatic(u.tank.group);
    RC.core.scene.remove(u.tank.group);
    units.splice(units.indexOf(u), 1);
    RC.car.health.reset(u.tank.group);
    u.tank.repair();
    if (spare) u.tank.dispose();
    else spare = u.tank;
  }

  function scrap(tank) {
    RC.car.removeDynamicStatic(tank.group);
    RC.car.health.reset(tank.group);
    tank.dispose();
  }

  /* A burning one stands; burnt out it stays where it is, out of the army. */
  function lost(u, dt) {
    var health = RC.car.health.state(u.tank.group);
    if (health === 'ok') return false;
    if (u.aim) stopAim(u);
    u.tank.state.speed = 0;
    u.tank.update(dt);
    if (health === 'burnt') retire(u);
    return true;
  }

  function plan(u, to) {
    var s = u.tank.state;
    var route = RC.satnav.route({ x: s.pos.x, z: s.pos.z, heading: s.heading }, { x: to.x, z: to.z });
    u.route = route.ok ? route.points.map(function (p) { return { x: p.x, z: p.z }; }) : [];
    u.route.push({ x: to.x, z: to.z });
  }

  function drive(u, dt, to, hold) {
    var s = u.tank.state;
    u.replan -= dt;
    if (u.replan <= 0) {
      plan(u, to);
      u.replan = 2.5;
    }
    while (u.route.length > 1 && flat(s.pos, u.route[0]) < 8) u.route.shift();
    var aim = u.route[0] || to;
    var off = wrap(Math.atan2(s.pos.x - aim.x, s.pos.z - aim.z) - s.heading);
    var input = { throttle: Math.abs(off) > 1.1 ? 0 : 1, steer: Math.max(-1, Math.min(1, off * 1.8)) };
    if (hold) input = { throttle: 0, steer: 0, brake: true };
    if (u.back > 0) {
      u.back -= dt;
      input = { throttle: -1, steer: 0.7 };
    }
    var x = s.pos.x, z = s.pos.z, heading = s.heading;
    u.tank.drive(dt, input);
    var car = onCar(u.tank, x, z);
    if (car || blocked(s.pos, u.tank)) {
      s.pos.x = x;
      s.pos.z = z;
      s.heading = heading;
      s.speed = 0;
      if (!car) {
        u.back = u.back > 0 ? 0 : 1.6;
        u.stuck++;
      }
    } else if (Math.abs(s.speed) > 3) u.stuck = 0;
    u.tank.update(dt);
  }

  /* It stands where it is from now on, out of the army: burnt out, or its
     crew taken by the warhead's flash. Another one may set out for it. */
  function retire(u) {
    if (u.aim) stopAim(u);
    u.tank.state.speed = 0;
    units.splice(units.indexOf(u), 1);
    wait = Math.max(wait, NEXT);
    wrecks.push(u.tank);
    if (wrecks.length > 3) scrap(wrecks.shift());
  }

  function stopAim(u) {
    u.aim = null;
    u.warn = 0;
    if (ring) ring.visible = false;
    if (banner) banner.style.display = 'none';
  }

  function warn(point) {
    if (!ring) {
      ring = new THREE.Mesh(new THREE.RingGeometry(2.4, 3, 40),
        new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0.8,
          depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false }));
      ring.rotation.x = -Math.PI / 2;
      RC.core.scene.add(ring);
    }
    if (!banner) {
      banner = document.createElement('div');
      banner.className = 'shop-msg';
      banner.id = 'tank-warning';
      banner.setAttribute('role', 'alert');
      banner.textContent = 'Tank taking aim! Get out of the red ring';
      document.body.appendChild(banner);
    }
    ring.position.set(point.x, RC.car.groundHeight(point.x, point.z) + 0.08, point.z);
    ring.visible = true;
    banner.style.display = '';
  }

  /* One gun at a time: warn, hold the mark where it was laid, then fire. */
  function gun(u, dt, pp, seen) {
    u.reload -= dt;
    var tank = u.tank, from = tank.muzzle.getWorldPosition(new THREE.Vector3());
    var gap = flat(tank.state.pos, pp);
    if (!u.aim) {
      var mark = new THREE.Vector3(pp.x, RC.car.groundHeight(pp.x, pp.z) + 1, pp.z);
      tank.aim(mark, dt);
      var busy = shell || units.some(function (o) { return o.aim; });
      if (busy || u.reload > 0 || !seen || gap > RANGE || gap < CLOSE ||
          Math.abs(tank.state.speed) > 1 || !RC.blast.clear(from, mark)) return;
      if (tank.aim(mark, 0) < 0.1) {
        u.aim = mark;
        u.warn = WARN;
        warn(mark);
      }
      return;
    }
    tank.aim(u.aim, dt);
    if (!RC.blast.clear(from, u.aim)) return stopAim(u);      /* cover came between */
    u.warn -= dt;
    ring.material.opacity = 0.45 + 0.45 * Math.abs(Math.sin(u.warn * 8));
    if (u.warn > 0) return;
    /* at the mark, and on past it for whoever has left it */
    shell = RC.tankShells.fire(from, u.aim.clone().sub(from), tank.group, false);
    if (RC.audio.explosion) RC.audio.explosion(flat(from, pp), 0.5);
    u.reload = RELOAD;
    u.aim = null;
    if (banner) banner.style.display = 'none';
  }

  function fly(dt) {
    if (shell && shell.fly(dt)) {
      shell = null;
      if (ring) ring.visible = false;
    }
  }

  function drop() {
    if (shell) {
      shell.remove();
      shell = null;
    }
    if (ring) ring.visible = false;
  }

  function withdraw(u, dt, pp) {
    if (u.aim) stopAim(u);
    var s = u.tank.state;
    u.gone += dt;
    if (flat(s.pos, pp) > 220 || (u.gone > 3 && flat(s.pos, pp) > 60 && !inView(s.pos))) return remove(u);
    drive(u, dt, { x: s.pos.x * 2 - pp.x, z: s.pos.z * 2 - pp.z }, false);
  }

  function update(dt) {
    var r = RC.police.response();
    var ps = RC.player.state;
    var him = ps.mode !== 'driving' ? ps.pos : RC.car.state.pos;
    fly(dt);
    if (!r.military) {
      wait = FIRST;
      units.slice().forEach(function (u) { if (!lost(u, dt)) withdraw(u, dt, him); });
      return;
    }
    wait -= dt;
    if (units.length < MOST && wait <= 0) {
      var place = spawnPlace(him);
      if (place) add(place, him);
      wait = place ? NEXT : 1;
    }
    /* while they search, they make for where he was last seen */
    var to = r.searching && r.lastSeen ? r.lastSeen : him;
    var spare_ = RC.player.down || RC.arrest.active;
    units.slice().forEach(function (u) {
      if (lost(u, dt)) return;
      u.gone = 0;
      var gap = flat(u.tank.state.pos, to);
      var clear = gap < RANGE && RC.blast.clear(
        u.tank.muzzle.getWorldPosition(new THREE.Vector3()),
        new THREE.Vector3(him.x, RC.car.groundHeight(him.x, him.z) + 1, him.z));
      /* room to brake in: it is a heavy thing */
      var v = u.tank.state.speed;
      /* a man at its side: they stop rather than roll over him */
      var beside = ps.mode === 'foot' && flat(u.tank.state.pos, him) < 9;
      drive(u, dt, to, beside || !!u.aim || (clear && gap < STAND + v * v / 12));
      if (spare_) { if (u.aim) stopAim(u); return; }
      gun(u, dt, him, clear && !r.searching);
      /* wedged somewhere unseen: another one sets out instead */
      if (u.stuck > 8 && !inView(u.tank.state.pos)) remove(u);
    });
  }

  /* Somebody is taking this one over: it is the army's no longer. */
  function capture(u) {
    if (u.aim) stopAim(u);
    units.splice(units.indexOf(u), 1);
    wait = Math.max(wait, NEXT);
  }

  function release(u) {
    u.reload = RELOAD;
    units.push(u);
  }

  function reset() {
    drop();
    units.slice().forEach(remove);
    wrecks.splice(0).forEach(scrap);
    wait = FIRST;
    if (banner) banner.style.display = 'none';
  }

  /* One tank drawn while the game loads, so that the first to arrive holds
     no frame up. */
  function warmUp(cam) {
    if (RC.tankEntry) RC.tankEntry.warmUp(cam);
    if (spare || units.length || !RC.models.armyTank) return;
    spare = RC.models.armyTank.create({ pos: RC.car.state.pos });
    RC.core.scene.add(spare.group);
    RC.core.renderer.render(RC.core.scene, cam);
    RC.core.scene.remove(spare.group);
  }

  return { update: update, reset: reset, warmUp: warmUp, units: units,
    capture: capture, release: release, struck: retire };
})();
