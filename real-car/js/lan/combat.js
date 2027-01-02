/* Real Car — guns and explosions between the players of a LAN game.
 *
 * A player sends where each pellet went from, which way, and how far it got
 * if something that stands still stopped it; the host alone says what it hit:
 * friends, passers-by, police or cars, with no more shots than the gun holds. The one hit loses health on his own ring, so he dies
 * and comes back by the same rules as alone, and everybody sees him fall.
 *
 * RC.lanCombat = { init(), update(dt), fired(gun, shots), boom(kind, at),
 *                  blasted(at, radius, inner, outer, owner),
 *                  officer(seat, from, at), judge(seat, gun, from, dirs) }
 *   dirs   per pellet a unit vector, with `reach` in m if cover stopped it */
window.RC = window.RC || {};
RC.lanCombat = (function () {
  'use strict';

  var GUNS = ['pistol', 'shotgun', 'smg', 'rifle'];
  var BOOMS = ['grenade', 'rocket', 'tnt', 'warhead'];
  var PISTOL = { interval: 250, mag: 12, reload: 1.2, damage: 12, range: 400, pellets: 1 };
  var RADIUS = 0.35, TALL = 1.8;
  var AT = 8;                  /* m a shot may start from where its owner is */
  var LATE = 0.3;              /* s his car may be ahead of the word of it */
  var PAST = 0.5;              /* m beyond his cover that still counts */
  var SEDAN = { x: 1.9, z: 4.6, height: 1.45 };   /* a model that does not say */

  var clock = 0, mags = {}, dead = false, booms = {}, down = {};

  function host() { return RC.lan.role === 'host'; }
  function guest() { return RC.lan.role === 'guest' && !!RC.lan.id; }
  function spec(gun) { return gun === 'pistol' ? PISTOL : RC.extraWeapons.GUNS[gun]; }
  function seats() { return [RC.lan.id].concat(RC.lan.peers); }

  /* a friend's feet, on foot and out of doors; else null */
  function there(seat) {
    var w = !down[seat] && RC.lanMotion.player(seat);
    return w && w.m && (seat === RC.lan.id || !w.room) ? w : null;
  }

  /* One more round out of his magazine, if it can have left it by now. */
  function load(seat, gun) {
    var g = spec(gun), key = seat + gun;
    var m = mags[key] || (mags[key] = { left: g.mag, at: -1e9 });
    var idle = clock - m.at;
    if (idle < g.interval / 1000 * 0.7) return false;
    if (idle >= g.reload) m.left = g.shells ? Math.min(g.mag, m.left + Math.floor(idle / g.reload)) : g.mag;
    if (m.left <= 0) return false;
    m.left--;
    m.at = clock;
    return true;
  }

  /* ---- where a pellet goes ---- */

  /* how far along the ray it enters a standing body, or null */
  function body(o, d, feet) {
    var flat = d.x * d.x + d.z * d.z;
    if (flat < 1e-6) return null;
    var t = ((feet.x - o.x) * d.x + (feet.z - o.z) * d.z) / flat;
    if (t <= 0 || Math.hypot(o.x + d.x * t - feet.x, o.z + d.z * t - feet.z) > RADIUS) return null;
    var y = o.y + d.y * t - feet.y;
    return y >= 0 && y <= TALL ? t : null;
  }

  /* the same for the box of a vehicle */
  function box(o, d, mesh) {
    var size = mesh.userData.size || SEDAN;
    var h = mesh.rotation.y, c = Math.cos(h), s = Math.sin(h), p = mesh.position;
    var from = [(o.x - p.x) * c - (o.z - p.z) * s, o.y - p.y, (o.x - p.x) * s + (o.z - p.z) * c];
    var to = [d.x * c - d.z * s, d.y, d.x * s + d.z * c];
    var low = [-size.x / 2, 0, -size.z / 2], high = [size.x / 2, size.height || 1.5, size.z / 2];
    var t0 = 0, t1 = Infinity;
    for (var k = 0; k < 3; k++) {
      if (Math.abs(to[k]) < 1e-6) {
        if (from[k] < low[k] || from[k] > high[k]) return null;
        continue;
      }
      var a = (low[k] - from[k]) / to[k], b = (high[k] - from[k]) / to[k];
      t0 = Math.max(t0, Math.min(a, b));
      t1 = Math.min(t1, Math.max(a, b));
    }
    return t0 > 0 && t0 <= t1 ? t0 : null;
  }

  /* What can be hit is somewhere a little else on the host than where the
     shooter saw it, so it sets no limit. */
  function moves(o) {
    var traffic = RC.traffic;
    function drawn(v) { return v.mesh === o; }
    for (; o; o = o.parent) {
      var tag = o.userData.weaponTarget;
      if (tag === 'person' || tag === 'aircraft' || o.userData.lanGhost ||
          RC.car && o === RC.car.mesh || traffic.vehicles.some(drawn) || traffic.wrecks.some(drawn)) {
        return true;
      }
    }
    return false;
  }

  /* m a pellet of this machine got before cover stopped it, or undefined */
  function reached(s) {
    return s.impact && !moves(s.impact.object) ? s.impact.point.distanceTo(s.origin) : undefined;
  }

  /* friends' cars that have somebody at the wheel, [{ driver, mesh }] */
  function occupied() { return RC.lanVehicles ? RC.lanVehicles.occupied() : []; }

  /* A car is its driver's to break: his machine takes the damage. */
  function dent(driver, amount) {
    if (driver === RC.lan.id) dented(Math.round(amount));
    else RC.lan.send('dent', Math.round(amount), driver);
  }

  function dented(amount) {
    var ps = RC.player.state;
    if (ps.mode !== 'driving' || !ps.car || RC.cheats && RC.cheats.invincible) return;
    RC.car.health.damage(ps.car.mesh || RC.car.mesh, amount);
  }

  /* The nearest thing on the way. The host's own trigger has already done
     with the town, so for him only friends count. */
  function aim(seat, o, d, range) {
    var best = null, near = range;
    function offer(t, what) {
      if (t !== null && t < near) { near = t; best = what; }
    }
    seats().forEach(function (other) {
      var w = other !== seat && there(other);
      if (w) offer(body(o, d, w), { seat: other });
    });
    occupied().forEach(function (c) {
      if (c.driver !== seat && RC.lanVehicles.carOf(seat) !== c.driver) {
        offer(box(o, d, c.mesh), { driver: c.driver });
      }
    });
    if (seat !== RC.lan.id) {
      RC.pedestrians.walking().forEach(function (w) {
        if (!w.down && !w.dead) offer(body(o, d, { x: w.x, y: w.root.position.y, z: w.z }), { walker: w });
      });
      /* the one arresting the host: shot, he falls as when the host does it */
      var cop = RC.arrest && RC.arrest.figure;
      if (cop) offer(body(o, d, cop.root.position), { walker: cop });
      /* officers out of their cruisers are no passers-by: their own list */
      ((RC.police && RC.police.footOfficers) || []).forEach(function (f) {
        offer(body(o, d, f.root.position), { walker: f });
      });
      [RC.traffic.vehicles, RC.traffic.wrecks].forEach(function (list) {
        list.forEach(function (v) { if (v.mesh) offer(box(o, d, v.mesh), { car: v.mesh }); });
      });
      var heli = RC.airPursuit && RC.airPursuit.craft;
      if (heli) offer(box(o, d, heli), { aircraft: true });
    }
    if (!best) return null;
    var at = { x: o.x + d.x * near, y: o.y + d.y * near, z: o.z + d.z * near };
    if (RC.blast && !RC.blast.clear(o, at)) return null;
    best.at = at;
    return best;
  }

  /* ---- the host ---- */

  function judge(seat, gun, from, dirs) {
    if (!host() || GUNS.indexOf(gun) < 0) return false;
    var g = spec(gun), w = RC.lanMotion.player(seat);
    if (down[seat] || RC.lanWounds && RC.lanWounds.out(seat)) return false;
    var car = occupied().filter(function (c) { return c.driver === seat; })[0];
    var off = AT + (car ? Math.hypot(car.vx || 0, car.vz || 0) * LATE : 0);
    if (!w || dirs.length > g.pellets || Math.hypot(from.x - w.x, from.z - w.z) > off || !load(seat, gun)) {
      return false;
    }
    var dents = {};
    /* a shotgun pellet against a pistol bullet, and a sniper's */
    var power = g.pellets > 1 ? 0.4 : g.damage >= 40 ? 1.6 : 1;
    dirs.forEach(function (d) {
      var hit = aim(seat, from, d, d.reach === undefined ? g.range : Math.min(g.range, d.reach + PAST));
      if (!hit) return;
      if (hit.seat) {
        RC.lanWounds.hit(hit.seat, from, hit.at, power);
      } else if (hit.driver) {
        dents[hit.driver] = (dents[hit.driver] || 0) + g.damage;
      } else if (hit.walker) {
        RC.weapons.knock(hit.walker.root, d, hit.at, power);
      } else if (hit.aircraft) {
        RC.airPursuit.damage(g.damage);
      } else if (RC.car.health) {
        RC.car.health.damage(hit.car, g.damage, null, hit.at);
      }
    });
    Object.keys(dents).forEach(function (key) { dent(Number(key), dents[key]); });
    bang(seat, from);
    return true;
  }

  function wound(seat, amount, x, z) {
    var d = [Math.round(Math.min(200, amount)), Math.round(x * 1000), Math.round(z * 1000)];
    if (seat === RC.lan.id) feel(d);
    else RC.lan.send('wound', d, seat);
  }

  function bang(seat, from) {
    var d = [seat, Math.round(from.x * 10), Math.round(from.y * 10), Math.round(from.z * 10)];
    RC.lan.send('bang', d);
    heard(d);
  }

  /* an officer of the host's town has fired on a friend */
  function officer(seat, from, at) {
    if (!host()) return;
    bang(0, from);
    var w = there(seat);
    if (w && Math.random() < 0.5) {
      /* anywhere on him, from the shins to the head */
      RC.lanWounds.hit(seat, from, { x: w.x, y: w.y + 0.4 + Math.random() * 1.3, z: w.z }, 1);
    }
  }

  /* One ring of an explosion on the host: the friends it reaches. The host
     and the one who set it off take theirs from their own blast. */
  function blasted(at, radius, inner, outer, owner, cars) {
    if (!host() || !RC.lan.id) return;
    RC.lan.peers.forEach(function (seat) {
      var w = seat !== owner && there(seat);
      if (!w) return;
      var p = { x: w.x, y: w.y + 0.9, z: w.z };
      var far = Math.hypot(p.x - at.x, p.y - at.y, p.z - at.z);
      if (far < inner || far >= outer || !RC.blast.clear(at, p)) return;
      var flat = Math.hypot(p.x - at.x, p.z - at.z) || 1;
      wound(seat, 110 * (1 - far / radius), (p.x - at.x) / flat, (p.z - at.z) / flat);
    });
    /* and their cars; the host's own, and the thrower's, their blast has done */
    occupied().forEach(function (c) {
      if (c.driver === RC.lan.id || c.driver === owner) return;
      var p = { x: c.mesh.position.x, y: c.mesh.position.y + 0.8, z: c.mesh.position.z };
      var far = Math.hypot(p.x - at.x, p.y - at.y, p.z - at.z);
      if (far >= inner && far < outer && RC.blast.clear(at, p)) dent(c.driver, cars * (1 - far / radius));
    });
  }

  /* A tank shell of the host's town has struck obj. True when that is a
     friend or the car one drives. */
  function shelled(obj, amount, dir) {
    if (!host() || !RC.lan.id) return false;
    var cars = occupied();
    for (var o = obj; o; o = o.parent) {
      var car = cars.filter(function (c) { return c.mesh === o && c.driver !== RC.lan.id; })[0];
      if (car) dent(car.driver, amount);
      else if (o.userData.lanSeat) wound(o.userData.lanSeat, 110, dir.x, dir.z);
      else continue;
      return true;
    }
    return false;
  }

  /* ---- what a player does, and sees ---- */

  function fired(gun, shots) {
    if (!RC.lan.id || !shots.length) return;
    if (RC.lanArms) RC.lanArms.shot(gun, shots);
    var from = shots[0].origin;
    if (host()) {
      return judge(RC.lan.id, gun, from, shots.map(function (s) {
        return { x: s.dir.x, y: s.dir.y, z: s.dir.z, reach: reached(s) };
      }));
    }
    var d = [GUNS.indexOf(gun), Math.round(from.x * 100), Math.round(from.y * 100), Math.round(from.z * 100)];
    shots.forEach(function (s) {
      var far = reached(s);
      d.push(Math.round(s.dir.x * 1000), Math.round(s.dir.y * 1000), Math.round(s.dir.z * 1000),
        far === undefined ? 0 : Math.max(1, Math.min(1e6, Math.round(far * 100))));
    });
    RC.lan.send('gun', d);
  }

  /* An explosion set off on this machine: the others are told of it. */
  function boom(kind, at, owner) {
    var k = BOOMS.indexOf(kind);
    if (!RC.lan.id || k < 0) return;
    var d = [k, Math.round(at.x * 10), Math.round(at.y * 10), Math.round(at.z * 10), owner || RC.lan.id];
    RC.lan.send(host() ? 'seen' : 'bomb', d);
  }

  function point(d) { return { x: d[1] / 10, y: d[2] / 10, z: d[3] / 10 }; }

  function feel(d) {
    RC.weapons.wounded(d[0], { x: d[1] / 1000, z: d[2] / 1000 });
  }

  function heard(d) {
    if (d[0] !== RC.lan.id) RC.weapons.heard(point(d));
  }

  /* a friend has died (1) or is back (0): he lies where he fell until then */
  function fell(d, seat) {
    down[seat] = !!d;
    var a = RC.lanWorld.avatar(seat);
    if (!a) return;
    a.dead = !!d;
    if (!d) return;
    a.fight.stop();
    a.fall = RC.player.fallFrom(0, 1, a.root.rotation.y);
  }

  function update(dt) {
    clock += dt;
    if (RC.lanArms) RC.lanArms.update(dt);
    if (!RC.lan.id) return;
    var now = RC.app.getState() === 'dead';
    if (now !== dead) RC.lan.send('died', now ? 1 : 0);
    dead = down[RC.lan.id] = now;
  }

  function whole(a, low, high) {
    return Array.isArray(a) && a.length >= low && a.length <= high &&
      a.every(function (v) { return Number.isInteger(v) && Math.abs(v) <= 1e6; });
  }

  function init() {
    var lan = RC.lan;
    if (RC.lanArms) RC.lanArms.init();
    lan.define('gun', { valid: function (d) {
      return whole(d, 8, 4 + 4 * 8) && (d.length - 4) % 4 === 0 && d[0] >= 0 && d[0] < 4 ? d : null;
    } });
    lan.define('wound', { valid: function (d) { return whole(d, 3, 3) && d[0] >= 0 && d[0] <= 200 ? d : null; } });
    lan.define('bang', { valid: function (d) { return whole(d, 4, 4) ? d : null; } });
    function blastData(d) { return whole(d, 5, 5) && d[0] >= 0 && d[0] < BOOMS.length ? d : null; }
    lan.define('bomb', { valid: blastData });
    lan.define('seen', { valid: blastData });
    lan.define('died', { relay: true, valid: function (d) { return d === 0 || d === 1 ? d : null; } });
    lan.on('gun', function (d, from) {
      if (!host()) return;
      var dirs = [];
      for (var i = 4; i < d.length; i += 4) {
        var v = { x: d[i] / 1000, y: d[i + 1] / 1000, z: d[i + 2] / 1000 };
        var long = Math.hypot(v.x, v.y, v.z) || 1;
        dirs.push({ x: v.x / long, y: v.y / long, z: v.z / long,
          reach: d[i + 3] > 0 ? d[i + 3] / 100 : undefined });
      }
      judge(from, GUNS[d[0]], { x: d[1] / 100, y: d[2] / 100, z: d[3] / 100 }, dirs);
    });
    lan.define('dent', { valid: function (d) { return Number.isInteger(d) && d > 0 && d <= 400 ? d : null; } });
    lan.on('wound', function (d) { if (guest()) feel(d); });
    lan.on('dent', function (d) { if (guest()) dented(d); });
    lan.on('bang', function (d) { if (guest()) heard(d); });
    /* a friend's explosive: the host's town takes it, everybody sees it.
       His walls he has already asked for (state.js). */
    lan.on('bomb', function (d, from) {
      if (!host() || d[0] > 2) return;     /* only the host can set off the warhead */
      var w = RC.lanMotion.player(from), at = point(d);
      if (!w || Math.hypot(at.x - w.x, at.z - w.z) > 700 || clock - (booms[from] || -1e9) < 0.5) return;
      booms[from] = clock;
      RC.weapons.ghostGone(BOOMS[d[0]], from);
      RC.blast.detonate(at, { kind: BOOMS[d[0]], remote: from });
      d[4] = from;
      lan.peers.forEach(function (id) { if (id !== from) lan.send('seen', d, id); });
    });
    lan.on('seen', function (d) {
      if (!guest() || d[4] === lan.id) return;
      RC.weapons.ghostGone(BOOMS[d[0]], d[4]);
      RC.blast.detonate(point(d), { kind: BOOMS[d[0]], ghost: true });
    });
    lan.on('died', fell);
    lan.on('leave', function (seat) { GUNS.forEach(function (g) { delete mags[seat + g]; }); delete booms[seat]; delete down[seat]; });
    lan.on('end', function () { mags = {}; booms = {}; down = {}; dead = false; });
  }

  return { init: init, update: update, fired: fired, boom: boom, blasted: blasted,
    officer: officer, judge: judge, shelled: shelled };
})();
