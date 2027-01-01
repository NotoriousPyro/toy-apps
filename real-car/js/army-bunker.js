/* Real Car — the old army bunker in the south-west: its doors, key card,
 * guards and alarm. The place itself is models/army-bunker.js.
 *
 * RC.armyBunker = {
 *   init(scene)      puts it into the world, once; reset() at every round
 *   update(dt)       every frame of play
 *   action(pos)      what the enter key does there: { text, hint, run } or null
 *   inside(pos)      under its roof, for camera, police and light
 *   lampsAt(pos)     the lamps that light somebody there, in the world, or null
 *   found            he has been in once; kept in the save. Until then no
 *                    map may show it: ask place(), null before
 *   alarm            the guards know of him; raiseAlarm() sets it off
 *   hits             how often he has been hit lately
 *   vault            for whoever takes the warhead: { x, z, reach, heading } to
 *                    stand and take it, inVault(pos), open (the door), warhead
 *                    (its mesh group on the cradle: hide it when it is taken,
 *                    every new round shows it again), rest (its middle, a
 *                    Vector3). Offer the taking in vault.action(pos), which
 *                    action() asks before anything else.
 * }
 *
 * The card for the vault lies on the command desk. The door in the east opens
 * from inside only. Four guards walk their rounds; they call out first, then
 * fire. Hit HITS times he is overpowered and the round goes on as after an
 * arrest. */
window.RC = window.RC || {};
RC.armyBunker = (function () {
  'use strict';

  var X = RC.models.armyBunker.SITE.x, Z = RC.models.armyBunker.SITE.z;
  var NEAR = 70, FAR = 100;      /* m: guards come and go */
  var HAZE = 440;                /* m: the mound is lost in the haze */
  var SIGHT = 12, HEARD = 2.6;   /* m he is seen ahead, or noticed close by */
  var CALL = 2.2;                /* s between the call and the guns */
  var FORGET = 9;                /* s without a sight of him */
  var HITS = 8, HEAL = 5;        /* hits he stands, s until one is forgotten */
  var APART = 0.8;               /* s: shots closer together count as one hit */
  var LOOKS = [
    { model: 0, coat: 0x4d5638, trousers: 0x454d33, skin: 0xe8b98a },
    { model: 1, coat: 0x525b3c, trousers: 0x4a5237, skin: 0x8d5a3b },
    { model: 0, coat: 0x485135, trousers: 0x414930, skin: 0xc98e62 },
    { model: 1, coat: 0x4d5638, trousers: 0x454d33, skin: 0xf0d0b0 }
  ];
  /* the ways inside, [x, z] in the plan, and what is in a straight line */
  var NODES = {
    porch: [0, 15.2], tunnel: [0, 9.5], mid: [0, 4], west: [-7.3, 4], east: [7.7, 4], end: [11.2, 4],
    quarters: [-7.3, 0.6], bunks: [-7, -1.6], command: [7.7, 0.6], desk: [9, -2.2], stores: [-7.2, 8],
    vault: [0, -3.6], cradle: [0, -7.4], back: [13.6, 4], far: [-11, 4]
  };
  var LINKS = [['porch', 'tunnel'], ['tunnel', 'mid'], ['far', 'west'], ['west', 'mid'], ['mid', 'east'], ['east', 'end'],
    ['end', 'back'], ['west', 'quarters'], ['quarters', 'bunks'], ['east', 'command'], ['command', 'desk'],
    ['west', 'stores'], ['mid', 'vault'], ['vault', 'cradle']];
  var ROUNDS = [['far', 'end'], ['command', 'desk'], ['bunks', 'quarters', 'west', 'stores'], ['vault']];

  var site = null, parts = null, yard = [], guards = [], spawnAt = 0;
  var doors = {}, card = false, alarm = false, siren = null, calm = 0, clock = 0;
  var hits = 0, healed = 0, cursor = 0, hintEl = null, here = false;

  function local(p) { return { x: p.x - X, z: p.z - Z }; }
  function world(x, z) { return new THREE.Vector3(X + x, 0, Z + z); }
  function saved() { return RC.save.load(); }

  function roomAt(pos) {
    if (!parts || !pos) return null;
    var x = pos.x - X, z = pos.z - Z;
    if (x < -13 || x > 17 || z < -16 || z > 18) return null;
    for (var i = 0; i < parts.rooms.length; i++) {
      var r = parts.rooms[i];
      if (x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) return r;
    }
    return null;
  }

  function inside(pos) { return !!roomAt(pos); }

  /* ---- the site and what leads to it ---- */

  function init(scene) {
    if (site || !RC.models.armyBunker) return;
    var root = scene.getObjectByName('world'), M = RC.models.armyBunker;
    if (!root) return;
    site = M.build();
    site.position.set(X, 0, Z);
    parts = site.userData;
    root.add(site);

    root.add(M.track([[-303, 250], [-330, 256], [-362, 282], [-385, 318], [-397, 360], [-401, 410],
      [-406, 452], [-420, 470], [-436, 467], [-440, 456]]));
    [['keepOut', -311, 243.5, Math.PI / 2 - 0.25], ['danger', -368, 279, 1.1], ['keepOut', -396, 330, 0.7],
      ['danger', -444.4, 463.5, 0.15]].forEach(function (s) {
      var sign = M.sign(s[0]);
      sign.position.set(s[1], 0, s[2]);
      sign.rotation.set(0, s[3], 0.04 * (s[1] % 2 ? 1 : -1));
      root.add(sign);
    });
    [[-400, 298, 24, 0.95], [-372.5, 269.5, 21, 0.95]].forEach(function (f) {
      var fence = M.fence(f[2]);
      fence.position.set(f[0], 0, f[1]);
      fence.rotation.y = f[3];
      root.add(fence);
    });

    [[-27, 16, 1], [-29, -4, 0], [-22, -27, 1], [2, -31, 0], [24, -25, 1], [31, -10, 0], [30, 17, 1],
      [17, 33, 0], [-15, 36, 1], [-24, 30, 0]].forEach(function (t) {
      var x = X + t[0], z = Z + t[1], tree = RC.models.trees.tree(t[2], x, z);
      tree.position.set(x, 0, z);
      root.add(tree);
    });
    /* never seen from the menu, nor from town */
    yard = root.children.slice(root.children.indexOf(site));
    yard.forEach(function (o) { o.visible = false; });
    Object.keys(parts.doors).forEach(function (name) {
      doors[name] = { part: parts.doors[name], open: false, share: 0, time: name === 'vault' ? 2.6 : 1.5 };
      parts.doors[name].box.gone = function () { return doors[name].share > 0.8; };
    });
    reset();
    /* the first guard stands ready, so that the menu builds his shader */
    guards.push(enlist(0));
    guards[0].m.root.visible = guards[0].m.shadow.visible = false;
  }

  /* ---- doors ---- */

  function press(name, open) {
    var d = doors[name];
    d.open = open;
    if (api.onDoor) api.onDoor(name, open);
    try {
      if (RC.synth && RC.synth.doorOpen) RC.synth[open ? 'doorOpen' : 'doorClose']();
    } catch (e) { /* a door works without its sound */ }
  }

  function moveDoors(dt) {
    var p = local(RC.player.state.pos), changed = false;
    Object.keys(doors).forEach(function (name) {
      var d = doors[name], b = d.part.box, was = d.share;
      if (d.open ? d.share >= 1 : d.share <= 0) return;
      /* never onto him: it waits until he has stepped aside */
      if (!d.open && Math.abs(p.x - b.x) < b.hx + 0.35 && Math.abs(p.z - b.z) < b.hz + 0.4) return;
      d.share = Math.max(0, Math.min(1, d.share + (d.open ? dt : -dt) / d.time));
      var k = d.share * d.share * (3 - 2 * d.share);
      d.part.leaf.position.x = d.part.home.x + d.part.slide[0] * k;
      d.part.leaf.position.z = d.part.home.z + d.part.slide[1] * k;
      changed = changed || (was > 0.8) !== (d.share > 0.8);
    });
    if (changed) block();
  }

  /* what stops people now: the walls, the furniture and the doors not open */
  function block() {
    parts.blocks = parts.solids.concat(Object.keys(doors).filter(function (n) { return doors[n].share <= 0.8; })
      .map(function (n) { return doors[n].part.box; }));
    parts.sight = parts.walls.concat(Object.keys(doors).filter(function (n) { return doors[n].share <= 0.4; })
      .map(function (n) { return doors[n].part.box; }));
    parts.blockStamp = (parts.blockStamp || 0) + 1;
  }

  /* ---- what the enter key does ---- */

  function offer(text, hint, run) { return { text: text, hint: 'Press F to ' + hint, run: run }; }

  function action(pos) {
    if (!parts || RC.player.down) return null;
    var p = local(pos);
    if (Math.abs(p.x) > 24 || Math.abs(p.z) > 27) return null;
    if (vault.action && vault.inVault(pos)) {
      var take = vault.action(pos);
      if (take) return take;
    }
    if (!card && Math.hypot(p.x - 10, p.z + 4) < 1.7 && p.z > -4) {
      return offer('Take', 'take the key card', function () {
        card = true;
        parts.card.visible = false;
        light();
        RC.hud.flash('Key card: opens the vault');
      });
    }
    function door(name, what) {
      var d = doors[name];
      return offer(d.open ? 'Close' : 'Open', (d.open ? 'close ' : 'open ') + what, function () { press(name, !d.open); });
    }
    if (Math.abs(p.x) < 1.6 && Math.abs(p.z - 13.5) < 1.9) return door('front', 'the steel door');
    if (Math.abs(p.x) < 1.7 && p.z > -7.6 && p.z < -3.4) {
      if (card || doors.vault.open || p.z < -5.6) return door('vault', 'the vault');
      return offer('Vault', 'try the vault door', function () { RC.hud.flash('Locked. It needs a key card'); });
    }
    if (Math.abs(p.z - 4) < 1.2 && p.x > 12.9 && p.x < 16.6) {
      if (p.x < 14.8 || doors.back.open) return door('back', 'the back door');
      return offer('Door', 'try the door', function () { RC.hud.flash('It only opens from the inside'); });
    }
    return null;
  }

  function hint() {
    var ps = RC.player.state;
    var a = ps.mode === 'foot' && ps.pos && !RC.player.down && !RC.player.touch() &&
      !(RC.weapons && RC.weapons.state.aiming) ? action(ps.pos) : null;
    if (!hintEl) {
      if (!a) return;
      hintEl = document.createElement('div');
      hintEl.className = 'shop-msg';
      hintEl.style.top = '80%';
      document.body.appendChild(hintEl);
    }
    hintEl.style.display = a ? '' : 'none';
    if (a && hintEl.textContent !== a.hint) hintEl.textContent = a.hint;
  }

  /* ---- guards ---- */

  function clear(ax, az, bx, bz, boxes) {
    return !boxes.some(function (b) { return RC.models.armyBunker.crosses(ax, az, bx, bz, b); });
  }

  /* the lamps that light a person, as player.js sums them up */
  function lampsAt(pos) {
    if (!inside(pos)) return null;
    var x = pos.x - X, z = pos.z - Z;
    return parts.lamps.filter(function (l) {
      return Math.hypot(l.p[0] - x, l.p[2] - z) < 9 && clear(x, z, l.p[0], l.p[2], parts.walls);
    }).map(function (l) { return { p: [l.p[0] + X, l.p[1], l.p[2] + Z], power: l.power }; });
  }

  /* the figures come in white trainers: dark up to the ankle */
  function boots(root) {
    root.traverse(function (o) {
      if (!o.isSkinnedMesh) return;
      var at = o.geometry.attributes.position, v = new THREE.Vector3(), tone = new Float32Array(at.count * 3);
      for (var i = 0; i < at.count; i++) {
        tone.fill(v.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld).y < 0.155 ? 0.045 : 1, i * 3, i * 3 + 3);
      }
      o.geometry.setAttribute('color', new THREE.BufferAttribute(tone, 3));
      o.material.vertexColors = true;
      o.material.needsUpdate = true;
    });
  }

  function enlist(n) {
    var way = ROUNDS[n], at = NODES[way[0]];
    var m = RC.gangs.makeMember({ id: 'army' }, LOOKS[n], world(at[0], at[1]), n === 3 ? Math.PI : 0, true);
    var g = { m: m, n: n, way: way, leg: 0, path: [], wait: 1 + n, sees: 0, lit: { value: new THREE.Vector4() } };
    var helmet = new THREE.Mesh(new THREE.SphereGeometry(0.138, 18, 9, 0, Math.PI * 2, 0, Math.PI * 0.55),
      new THREE.MeshStandardMaterial({ color: 0x454d33, roughness: 0.8 }));
    helmet.scale.set(1, 0.92, 1.14);
    helmet.castShadow = true;
    helmet.userData.armour = 'head';
    m.root.updateMatrixWorld(true);
    var head = m.root.userData.size ? m.root.userData.size.height : 1.8;
    m.rig.spine.worldToLocal(helmet.position.set(m.root.position.x, m.root.position.y + head - 0.075, m.root.position.z));
    /* the figure's bones carry a scale of their own */
    helmet.scale.divideScalar(m.rig.spine.getWorldScale(new THREE.Vector3()).x);
    m.rig.spine.add(helmet);
    boots(m.root);
    m.root.traverse(function (o) { RC.player.lightFigure(o, g.lit, 'bunker-guard'); });
    return g;
  }

  function dismiss() {
    guards.forEach(function (g) { RC.gangs.removeMember(g.m); });
    guards = [];
  }

  function nearestNode(x, z) {
    var best = null, least = Infinity;
    Object.keys(NODES).forEach(function (name) {
      var n = NODES[name], d = Math.hypot(n[0] - x, n[1] - z);
      if (d < least && clear(x, z, n[0], n[1], parts.blocks)) { least = d; best = name; }
    });
    return best;
  }

  /* corner by corner from where he stands to a spot; [] when there is no way */
  function route(x, z, tx, tz) {
    if (clear(x, z, tx, tz, parts.blocks)) return [[tx, tz]];
    var from = nearestNode(x, z), to = nearestNode(tx, tz);
    if (!from || !to) return [];
    var came = {}, queue = [from];
    came[from] = from;
    while (queue.length && !came[to]) {
      var at = queue.shift();
      LINKS.forEach(function (l) {
        var next = l[0] === at ? l[1] : l[1] === at ? l[0] : null;
        if (!next || came[next]) return;
        if (!clear(NODES[at][0], NODES[at][1], NODES[next][0], NODES[next][1], parts.blocks)) return;
        came[next] = at;
        queue.push(next);
      });
    }
    if (!came[to]) return [];
    var way = [[tx, tz]];
    for (var n = to; ; n = came[n]) {
      way.unshift(NODES[n]);
      if (n === from) return way;
    }
  }

  function sees(g, p) {
    var at = local(g.m.root.position), dx = p.x - at.x, dz = p.z - at.z, d = Math.hypot(dx, dz);
    if (d > SIGHT || !clear(at.x, at.z, p.x, p.z, parts.sight)) return false;
    if (d < HEARD || g.sees > 0) return true;
    var yaw = g.m.root.rotation.y;
    return (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / d > 0.45;
  }

  function raiseAlarm() {
    calm = 0;
    if (alarm) return;
    alarm = true;
    if (!siren && RC.synth && RC.synth.houseAlarm) siren = RC.synth.houseAlarm(12);
    parts.beacons.visible = true;
  }

  function calmDown() {
    alarm = false;
    if (siren) siren.stop();
    siren = null;
    parts.beacons.visible = false;
    guards.forEach(function (g) { g.path = []; g.wait = 1; g.sees = 0; g.called = false; });
  }

  function march(g, dt, p, target) {
    var m = g.m, root = m.root, at = root.position;
    if (m.weapon) m.weapon.restore();
    if (root.userData.shotDown) {
      if (!m.down) { m.down = true; raiseAlarm(); }
      RC.gangs.updateShadow(m);
      return;
    }
    var seen = target && sees(g, p), l = local(at);
    if (RC.npcWounds && RC.npcWounds.hurt(root)) raiseAlarm();
    if (seen) {
      if (!g.called) {
        g.called = true;
        if (!alarm) RC.hud.flash('\u201CHalt! Restricted area!\u201D');
      }
      g.sees += dt;
      if (g.sees > CALL || alarm) raiseAlarm();
      g.last = { x: p.x, z: p.z };
      g.path = [];
    } else {
      g.sees = Math.max(0, g.sees - dt * 0.4);
      if (!alarm) g.called = g.called && g.sees > 0;
    }
    /* after him to where he was last, or on with the round */
    g.wait -= dt;
    if (!seen && !g.path.length && g.wait <= 0) {
      if (alarm && target) {
        var way = route(l.x, l.z, p.x, p.z);
        /* two stay by the vault and in the hall, two go looking */
        g.path = g.n % 2 ? way.slice(0, Math.max(0, way.length - 1)) : way;
        g.wait = 1.2;
      } else {
        g.leg = (g.leg + 1) % g.way.length;
        var to = NODES[g.way[g.leg]];
        if (Math.hypot(to[0] - l.x, to[1] - l.z) > 0.3) g.path = route(l.x, l.z, to[0], to[1]);
        g.wait = 2.5 + g.n;
      }
    }
    /* a door shut in front of him: he thinks again */
    var goal = g.path[0];
    if (goal && !clear(l.x, l.z, goal[0], goal[1], parts.blocks)) { g.path = []; goal = null; }
    var face = seen ? p : goal ? { x: goal[0], z: goal[1] } : null;
    var want = face ? Math.atan2(l.x - face.x, l.z - face.z) : g.n === 3 && Math.hypot(l.x, l.z + 3.6) < 0.4 ? Math.PI : root.rotation.y;
    var turn = Math.atan2(Math.sin(want - root.rotation.y), Math.cos(want - root.rotation.y));
    root.rotation.y += Math.max(-5 * dt, Math.min(5 * dt, turn));
    if (goal && Math.abs(turn) < 0.6) {
      var far = Math.hypot(goal[0] - l.x, goal[1] - l.z), step = (alarm ? 3.4 : 1.35) * (RC.npcWounds ? RC.npcWounds.slow(root) : 1) * dt;
      /* two men do not stand in one spot */
      var crowded = guards.some(function (o) {
        if (o === g || o.m.down || o.n > g.n) return false;
        var q = o.m.root.position, ox = q.x - at.x, oz = q.z - at.z;
        return Math.hypot(ox, oz) < 0.9 && ox * (goal[0] - l.x) + oz * (goal[1] - l.z) > 0;
      });
      if (!crowded) {
        var k = Math.min(1, step / Math.max(far, 0.001));
        at.x += (goal[0] - l.x) * k;
        at.z += (goal[1] - l.z) * k;
        if (far <= step) g.path.shift();
      }
    }
    m.gait.step(dt, at.x, at.y, at.z, root.rotation.y);
    var aim = null, fire = false;
    if (seen) {
      aim = RC.player.state.pos.clone();
      aim.y += 1.15;
      fire = Math.abs(turn) < 0.25;
    }
    if (m.weapon) {
      m.weapon.update(dt, fire ? 'aim' : alarm ? 'ready' : 'holster', aim);
      if (RC.crewFire.update(dt, root, m.weapon, fire && alarm && g.sees > CALL * 0.6 ? RC.player : null, aim)) struck();
    }
    RC.gangs.updateShadow(m);
    RC.player.sumLamps(g.lit.value, lampsAt(at) || [], at, 1);
  }

  function struck() {
    if (clock - healed < APART) return;
    hits++;
    healed = clock;
    if (hits === HITS - 3) RC.hud.flash('Badly hurt! Get out or take cover');
    if (hits < HITS) return;
    hits = 0;
    calmDown();
    RC.app.setState('busted');
  }

  /* ---- every frame ---- */

  /* the reader shines red, and green once he has the card */
  function light() {
    parts.cardLight.material.color.setHex(card ? 0x3cff6a : 0xff3a2a);
  }

  function update(dt) {
    if (!parts) return;
    var ps = RC.player.state, pos = ps.pos;
    if (!pos) return;
    var away = Math.hypot(pos.x - X, pos.z - Z);
    /* a friend may be going through them, however far off this one is */
    moveDoors(dt);
    yard.forEach(function (o) { o.visible = away < HAZE; });
    if (away > FAR) {
      if (guards.length) dismiss();
      if (alarm) calmDown();
      if (hintEl) hintEl.style.display = 'none';
      here = false;
      return;
    }
    clock += dt;
    var p = local(pos), foot = ps.mode === 'foot', room = foot && !RC.player.down ? roomAt(pos) : null;
    here = foot && inside(pos);
    if (away < NEAR && guards.length < ROUNDS.length && clock > spawnAt) {
      guards.push(enlist(guards.length));
      spawnAt = clock + 0.15;
    }
    if (room && room.name !== 'porch' && room.name !== 'backPorch' && !saved().bunkerFound) {
      saved().bunkerFound = true;
      RC.save.save();
      RC.hud.flash('Secret found: army bunker');
    }
    /* a shot is heard all over the place */
    var latest = RC.crewThreats.latest;
    if (latest !== cursor) {
      if (away < 32 && RC.crewThreats.since(cursor).some(function (s) { return s.shooter === RC.player; }) && here) raiseAlarm();
      cursor = latest;
    }
    var deep = room && room.name !== 'porch' && room.name !== 'backPorch' && !RC.arrest.active;
    guards.forEach(function (g) {
      /* from outside one sees them only through an open door */
      var show = here || doors.front.share > 0 || doors.back.share > 0;
      g.m.root.visible = show;
      g.m.shadow.visible = show;
      march(g, dt, p, !!deep);
    });
    if (alarm) {
      var watched = deep && guards.some(function (g) { return !g.m.down && g.sees > 0.2 && sees(g, p); });
      calm = watched ? 0 : calm + dt;
      if (siren) siren.setDistance(here ? 12 : 12 + away);
      parts.beacons.material.color.setRGB(clock % 0.8 < 0.4 ? 2.6 : 0.35, 0.05, 0.03);
      if (calm > (deep ? FORGET * 2 : FORGET)) calmDown();
    }
    if (hits && clock - healed > HEAL) { hits--; healed = clock; }
    hint();
  }

  function reset() {
    if (!parts) return;
    Object.keys(doors).forEach(function (name) {
      var d = doors[name];
      d.open = false;
      d.share = 0;
      d.part.leaf.position.set(d.part.home.x, 0, d.part.home.z);
    });
    block();
    card = false;
    parts.card.visible = parts.warhead.visible = true;
    light();
    calmDown();
    dismiss();
    hits = 0;
    cursor = RC.crewThreats ? RC.crewThreats.latest : 0;
    if (hintEl) hintEl.style.display = 'none';
    if (RC.lanFalls) RC.lanFalls.reset();
  }

  /* on the maps from the day he has found it; the road is where the track begins */
  function place() {
    if (!parts || !saved().bunkerFound) return null;
    return { id: 'bunker', kind: 'bunker', name: 'Army bunker', x: X, z: Z + 20, approach: { x: -303, z: 250 } };
  }

  var vault = {
    x: X, z: Z - 8.9, reach: 0.9, heading: 0, action: null,
    /* what is taken lies here: half widths along x and z */
    cradle: { x: X, z: Z - 11, hx: 0.8, hz: 1.5 },
    inVault: function (pos) { var r = roomAt(pos); return !!r && r.name === 'vault'; },
    get open() { return !!doors.vault && doors.vault.share > 0.8; },
    get warhead() { return parts && parts.warhead; },
    get rest() { return new THREE.Vector3(X, 0.93, Z - 11); }
  };

  /* the doors for a LAN game (lan/bunker.js) */
  function setDoor(name, open) { if (doors[name]) doors[name].open = open; }
  function openDoors() { return Object.keys(doors).filter(function (n) { return doors[n].open; }); }

  var api = {
    setDoor: setDoor, openDoors: openDoors, onDoor: null,
    init: init, update: update, reset: reset, action: action, inside: inside, lampsAt: lampsAt,
    place: place, raiseAlarm: raiseAlarm, vault: vault,
    get found() { return !!saved().bunkerFound; },
    get alarm() { return alarm; },
    get hits() { return hits; },
    get guards() { return guards; },
    relieve: dismiss
  };
  return api;
})();
