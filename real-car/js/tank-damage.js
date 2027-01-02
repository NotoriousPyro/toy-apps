/* Real Car — js/tank-damage.js: what hits do to a tank.
 *
 * RC.tankDamage.attach(tank)  armyTank.create() does this
 * RC.tankDamage.update(dt)    smoke and flames of the hurt ones
 * RC.tankDamage.hulls()       every tank there is (its group)
 *
 * The health itself is the cars' (RC.car.health), so that it stays with the
 * tank when somebody takes it over; burning and wreck are theirs too. Through
 * tank.group.userData the cars' code asks
 *   near(at)                    the point of the hull nearest a burst
 *   plate(amount, at, blast, from) -> the health that hit takes: bullets only
 *                                 chip the paint, explosions leave a torn scar
 * Enough of them throw a track or stop the engine before the tank burns. */
window.RC = window.RC || {};
RC.tankDamage = (function () {
  'use strict';

  var SPARED = 25, SHARE = 0.28;      /* armour: a blast's harm less this, times that */
  var CHIPS = 24, SCARS = 10, PUFFS = 30;
  var tanks = [], shared = null, told = false;

  function canvas(draw) {
    var c = document.createElement('canvas');
    c.width = c.height = 128;
    var seed = 7;
    draw(c.getContext('2d'), function () { seed = seed * 16807 % 2147483647; return seed / 2147483647; });
    var map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    map.encoding = THREE.sRGBEncoding;
    return map;
  }

  function blob(g, random, r, css) {
    g.fillStyle = css;
    g.beginPath();
    for (var i = 0; i < 18; i++) {
      var a = i / 18 * Math.PI * 2, k = r * (0.6 + random() * 0.6);
      g.lineTo(64 + Math.cos(a) * k, 64 + Math.sin(a) * k);
    }
    g.fill();
  }

  function fade(inner, outer) {
    return canvas(function (g) {
      var glow = g.createRadialGradient(64, 64, 4, 64, 64, 62);
      glow.addColorStop(0, inner);
      glow.addColorStop(1, outer);
      g.fillStyle = glow;
      g.fillRect(0, 0, 128, 128);
    });
  }

  function resources() {
    if (shared) return shared;
    function decal(map) {
      return new THREE.MeshStandardMaterial({ map: map, transparent: true, depthWrite: false,
        roughness: 0.5, metalness: 0.35, polygonOffset: true, polygonOffsetFactor: -4 });
    }
    shared = {
      plane: new THREE.PlaneGeometry(1, 1),
      shard: new THREE.ConeGeometry(0.06, 0.2, 3),
      torn: new THREE.MeshStandardMaterial({ color: '#55534c', roughness: 0.45, metalness: 0.7 }),
      chip: decal(canvas(function (g, random) {
        blob(g, random, 46, 'rgba(30,30,26,0.85)');
        blob(g, random, 30, '#c9ccce');
        blob(g, random, 12, '#55585a');
      })),
      scar: decal(canvas(function (g, random) {
        var soot = g.createRadialGradient(64, 64, 10, 64, 64, 63);
        soot.addColorStop(0, 'rgba(8,7,5,0.95)');
        soot.addColorStop(0.6, 'rgba(12,10,8,0.75)');
        soot.addColorStop(1, 'rgba(20,16,10,0)');
        g.fillStyle = soot;
        g.fillRect(0, 0, 128, 128);
        g.strokeStyle = 'rgba(150,150,145,0.6)';
        g.lineWidth = 1.5;
        for (var i = 0; i < 9; i++) {
          var a = random() * Math.PI * 2, r = 26 + random() * 18;
          g.beginPath();
          g.moveTo(64 + Math.cos(a) * 14, 64 + Math.sin(a) * 14);
          g.lineTo(64 + Math.cos(a + 0.1) * r, 64 + Math.sin(a + 0.1) * r);
          g.stroke();
        }
        blob(g, random, 25, '#77746c');
        blob(g, random, 19, '#3f3a34');
        blob(g, random, 13, '#070605');
      })),
      smoke: fade('rgba(255,255,255,0.85)', 'rgba(255,255,255,0)'),
      flame: fade('rgba(255,225,110,1)', 'rgba(240,70,0,0)')
    };
    return shared;
  }

  function own(tank) {
    return !!(RC.tankDrive && RC.tankDrive.active() && RC.tankDrive.tank === tank);
  }

  function say(tank, mine, theirs) {
    var camera = RC.camera && RC.camera.camera;
    if (RC.hud && (own(tank) || camera && camera.position.distanceTo(tank.group.position) < 150)) {
      RC.hud.flash(own(tank) ? mine : theirs);
    }
  }

  function near(tank, at) {
    var p = tank.group.worldToLocal(new THREE.Vector3(at.x, at.y, at.z)), b = tank.bounds;
    p.x = Math.max(-b.halfWidth, Math.min(b.halfWidth, p.x));
    p.y = Math.max(0.3, Math.min(b.height, p.y));
    p.z = Math.max(-b.halfLength, Math.min(b.halfLength, p.z));
    return tank.group.localToWorld(p);
  }

  /* The armour under a hit: looked for from outside towards the tank's core.
     A burst already inside the hull is taken to have come from `from`. */
  function surface(tank, at, from) {
    var local = tank.group.worldToLocal(new THREE.Vector3(at.x, at.y, at.z));
    var core = new THREE.Vector3(0, Math.max(1, Math.min(2.1, local.y)),
      Math.max(-2.4, Math.min(2.4, local.z * 0.85)));
    var inside = Math.abs(local.x) < 1 && Math.abs(local.z) < 2.6 && local.y < 2.3;
    var start = inside && from ? tank.group.worldToLocal(new THREE.Vector3(from.x, from.y + 1.8, from.z)) :
      local.clone().sub(core).setLength(local.distanceTo(core) + 2).add(core);
    tank.group.localToWorld(start);
    tank.group.localToWorld(core);
    var ray = new THREE.Raycaster(start, core.sub(start).normalize());
    var hit = ray.intersectObjects(tank.plates, false)[0];
    if (!hit) return null;
    return { mesh: hit.object, point: hit.object.worldToLocal(hit.point.clone()),
      normal: hit.face.normal.clone() };
  }

  function still(mesh) {
    mesh.userData.weaponEffect = true;
    mesh.raycast = function () {};
    return mesh;
  }

  function mark(rec, spot, heavy) {
    if (!spot) return;
    var kit = resources(), scar = new THREE.Group(), size = heavy ? 1.15 : 0.15;
    scar.name = heavy ? 'tank-scar' : 'tank-chip';
    var face = still(new THREE.Mesh(kit.plane, heavy ? kit.scar : kit.chip));
    face.scale.set(size, size, 1);
    face.rotation.z = Math.random() * 6.28;
    face.receiveShadow = true;
    scar.add(face);
    if (heavy) {
      /* the lips of the hole, bent outwards */
      for (var i = 0; i < 8; i++) {
        var a = i / 8 * 6.283 + Math.random() * 0.5, r = 0.13 + Math.random() * 0.07;
        var shard = still(new THREE.Mesh(kit.shard, kit.torn));
        shard.position.set(Math.cos(a) * r, Math.sin(a) * r, 0.05);
        shard.rotation.set(0, 0, a - Math.PI / 2);
        shard.rotateX(0.7 + Math.random() * 0.5);
        shard.scale.set(1, 0.4 + Math.random() * 0.5, 0.35);
        scar.add(shard);
      }
    }
    scar.position.copy(spot.point).addScaledVector(spot.normal, 0.012 + Math.random() * 0.008);
    scar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), spot.normal);
    spot.mesh.add(scar);
    var list = heavy ? rec.scars : rec.chips;
    list.push(scar);
    if (list.length > (heavy ? SCARS : CHIPS)) {
      var old = list.shift();
      old.parent.remove(old);
    }
  }

  function plate(rec, amount, at, blast, from) {
    var tank = rec.tank;
    if (!at || RC.car.health.state(tank.group) !== 'ok') return 0;
    if (RC.cheats && RC.cheats.protectsVehicle(tank.group)) return 0;
    tank.group.updateMatrixWorld(true);
    var harm = blast ? Math.max(0, amount - SPARED) * SHARE : 0;
    mark(rec, surface(tank, at, from), harm > 4);
    if (!harm) {
      if (!told && !blast) say(tank, 'Bullets only scratch your armour', 'Bullets only scratch a tank');
      told = told || !blast;
      return 0;
    }
    /* thin at the stern and on the roof, thick at the nose */
    var p = tank.group.worldToLocal(new THREE.Vector3(at.x, at.y, at.z));
    var inside = Math.abs(p.x) < 1 && Math.abs(p.z) < 2.6 && p.y < 2.3;
    if (inside && from) p = tank.group.worldToLocal(new THREE.Vector3(from.x, from.y, from.z));
    var ahead = Math.abs(p.z) / tank.bounds.halfLength > Math.abs(p.x) / tank.bounds.halfWidth;
    harm *= ahead ? (p.z < 0 ? 0.7 : 1.4) : 1;
    /* kept for friends, who may only see this tank once it is taken */
    var hits = tank.hits || (tank.hits = []), l = tank.group.worldToLocal(new THREE.Vector3(at.x, at.y, at.z));
    var f = from ? tank.group.worldToLocal(new THREE.Vector3(from.x, from.y, from.z)) : l;
    if (hits.length < 200) hits.push([amount * 10, l.x * 100, l.y * 100, l.z * 100,
      f.x * 100, f.y * 100, f.z * 100].map(Math.round));
    var health = RC.car.health.of(tank.group), left = health - harm;
    if (health === 100) say(tank, 'Your tank is hit', 'Direct hit on the tank');

    if (!inside && !ahead && p.y < 1.4) {
      var side = p.x < 0 ? 0 : 1;
      rec.tracks[side] -= harm * 2.5;
      if (rec.tracks[side] <= 0 && !tank.broken[side]) {
        tank.throwTrack(side);
        tank.state.limp = 0;
        say(tank, 'Track broken: you cannot drive, the gun still works', 'The tank has lost a track');
      }
    }
    if (left > 0 && left <= 22 && health > 22) {
      tank.state.limp = 0;
      say(tank, 'Engine knocked out: one more hit or two and it burns', 'The tank’s engine is knocked out');
    } else if (left > 22 && left <= 55 && health > 55) {
      tank.state.limp = Math.min(tank.state.limp, 0.45);
      say(tank, 'Engine damaged: the tank is slow', 'The tank is damaged and slowing');
    }
    return harm;
  }

  function puff(rec) {
    var p = rec.puffs.find(function (o) { return o.age >= o.life; });
    if (p || rec.puffs.length >= PUFFS) return p;
    var sprite = still(new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false })));
    sprite.name = 'tank-smoke';
    RC.core.scene.add(sprite);
    p = { sprite: sprite, age: 0, life: 0 };
    rec.puffs.push(p);
    return p;
  }

  function emit(rec, flame, bad) {
    var p = puff(rec);
    if (!p) return;
    var kit = resources(), tank = rec.tank, m = p.sprite.material;
    tank.group.updateMatrixWorld(true);
    p.sprite.position.set((Math.random() - 0.5) * (flame ? 1.6 : 0.9), flame ? 2 : 1.6,
      2.2 + (Math.random() - 0.5) * 0.8);
    tank.group.localToWorld(p.sprite.position);
    p.flame = flame;
    p.age = 0;
    p.life = flame ? 0.5 + Math.random() * 0.3 : 2 + Math.random();
    p.size = flame ? 1.1 + Math.random() * 0.8 : 0.7 + bad * 0.5;
    p.rise = flame ? 1.4 : 1.5 + bad;
    m.map = flame ? kit.flame : kit.smoke;
    m.color.setScalar(flame ? 1 : 0.3 * (1 - bad) + 0.01);
    m.needsUpdate = true;
    p.most = flame ? 0.95 : 0.35 + bad * 0.5;
  }

  function clearPuffs(rec) {
    rec.puffs.forEach(function (p) {
      RC.core.scene.remove(p.sprite);
      p.sprite.material.dispose();
    });
    rec.puffs = [];
  }

  /* burnt out: the turret lifted off its ring and the gun gone slack */
  function slump(rec) {
    var tank = rec.tank;
    rec.slumped = { y: tank.turret.position.y, turn: tank.turret.rotation.y };
    tank.turret.position.y += 0.1;
    tank.turret.rotation.set(0.07, rec.slumped.turn + 0.45, -0.11);
    tank.barrel.rotation.x = -0.13;
    tank.throwTrack(0);
    tank.state.limp = 0;
    tank.update(0);
  }

  function update(dt) {
    tanks.forEach(function (rec) {
      var group = rec.tank.group;
      if (!group.parent) return clearPuffs(rec);
      /* the cars' fire is low in the hull: its own flames stay on the deck
         while it burns, and the wreck goes on smoking */
      var state = RC.car.health.state(group);
      if (state === 'burnt' && !rec.slumped) slump(rec);
      var health = state === 'burnt' ? 40 : state === 'burning' ? 0 : RC.car.health.of(group);
      var bad = Math.max(0, Math.min(1, (80 - health) / 65));
      if (bad > 0) {
        rec.due -= dt;
        if (rec.due <= 0) {
          rec.due = 0.18 - bad * 0.08;
          emit(rec, false, bad);
          if (health <= 35) emit(rec, true, bad);
          if (health === 0) emit(rec, true, bad);
        }
      }
      rec.puffs.forEach(function (p) {
        if (p.age >= p.life) { p.sprite.visible = false; return; }
        p.age += dt;
        var k = Math.min(1, p.age / p.life);
        p.sprite.visible = true;
        p.sprite.position.y += p.rise * dt;
        p.sprite.scale.setScalar(p.size * (p.flame ? 1 - k * 0.6 : 1 + k * 3));
        p.sprite.material.opacity = p.most * Math.min(1, k * 8) * (1 - k);
      });
    });
  }

  function attach(tank) {
    var rec = { tank: tank, tracks: [60, 60], scars: [], chips: [], puffs: [], due: 0 };
    tanks.push(rec);
    var data = tank.group.userData;
    data.weaponTarget = 'car';
    data.near = function (at) { tank.group.updateMatrixWorld(true); return near(tank, at); };
    data.plate = function (amount, at, blast, from) { return plate(rec, amount, at, blast, from); };
    var dispose = tank.dispose;
    tank.repair = function () {
      rec.scars.concat(rec.chips).forEach(function (s) { s.parent.remove(s); });
      rec.scars = [];
      rec.chips = [];
      rec.tracks = [60, 60];
      tank.hits = [];
      clearPuffs(rec);
      if (rec.slumped) {
        tank.turret.position.y = rec.slumped.y;
        tank.turret.rotation.set(0, rec.slumped.turn, 0);
        tank.barrel.rotation.x = 0;
        rec.slumped = null;
      }
      tank.mendTracks();
      tank.state.limp = 1;
    };
    tank.dispose = function () {
      tank.repair();
      var i = tanks.indexOf(rec);
      if (i >= 0) tanks.splice(i, 1);
      dispose();
    };
  }

  function hulls() { return tanks.map(function (rec) { return rec.tank.group; }); }

  return { attach: attach, update: update, hulls: hulls };
})();
