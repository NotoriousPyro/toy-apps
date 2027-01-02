/* Real Car — what a friend who comes late must find as the host has it.
 *
 * Damage is not sent as shapes: every blow on a building is, and each
 * machine breaks its own copy of the town with the same blows in the same
 * order. The host keeps the list. A friend gets it from the start, a few at
 * a time, then each new blow as it lands. A friend's own blows go to the
 * host and come back in their place in the list.
 *
 * Also shared: which buildings burn, which weapons lie taken, and the time of day. What a friend
 * earns in another's town is not written to his own save.
 *
 * RC.lanState = { init(), update(dt), pickUp(kind, i) }
 *
 * In a dedicated city a pickup is the server's to give: pickUp() asks for it,
 * and the game hands it over (grant) only when the answer comes. kind 0 is
 * a place of weapons.spots(), 1 one of extraWeapons.spots(). */
window.RC = window.RC || {};
RC.lanState = (function () {
  'use strict';

  var PERIOD = 0.05, BATCH = 4;      /* 80 blows a second at most */
  var MOST = 4000;                   /* blows kept: more than a town takes */
  var CLOCK = 2;                     /* s between times of day */
  var BUNKER = -1;                   /* for 'restore': not a building but the bunker */
  /* a blow on the bunker carries, as `only`, the roofs the host left open */
  /* numbers in each kind of blow */
  var SIZE = { warhead: 4, wave: 4, blast: 5, hit: 7, porch: 6, post: 5, column: 3, rotor: 9, furniture: 5, bunker: 5, bunkerHit: 6, breach: 11, parked: 6, burnt: 2, retired: 2, restore: 1, skip: 0 };

  var own = {};                      /* the functions as they were */
  var log = [], epoch = 1, sent = {};
  var seen = { epoch: 0, next: 0, asked: false };
  var moved = [];                    /* parked cars still sliding or going over */
  var taken = '', guns = '', burning = '', shown = [], elapsed = 0, since = 0;

  function guest() { return RC.lan.role === 'guest' && !!RC.lan.id; }

  /* the solid of building n, and the whole that it belongs to */
  function solid(n) { return RC.buildingRegistry.find(n); }
  function bodyAt(n) {
    var o = solid(n);
    return o ? RC.buildingDamage.bodyOf(o) : null;
  }

  function note(kind, data, only) {
    if (log.length >= MOST) return;
    log.push(only === undefined ? [kind, data] : [kind, data, only]);
  }

  /* Do one blow from the list. */
  function apply(kind, d, only) {
    /* a blow this town cannot take is not worth the game */
    try { strike(kind, d, only); } catch (e) { console.warn('lan blow ' + kind, e); }
  }

  function strike(kind, d, only) {
    if (kind === 'warhead') {
      RC.blast.witness({ x: d[0], y: d[1], z: d[2] }, d[3]);
      return;
    }
    if (kind === 'retired') {
      RC.player.standBack(d[0], d[1]);
      return;
    }
    if (kind === 'restore' && d[0] === BUNKER) {
      if (RC.armyBunker) RC.armyBunker.mend();
      return;
    }
    if (kind === 'restore') {
      var mended = bodyAt(d[0]);
      /* nothing broken of the building itself: its furniture may still be */
      if (mended && !RC.buildingRestoration.restore(mended) && RC.furnitureImpact) {
        RC.furnitureImpact.restore(mended);
      }
      return;
    }
    if (kind === 'parked') {
      RC.player.lay(d[0], d[1], d[2], d[3], d[4], d[5]);
      return;
    }
    if (kind === 'burnt') {
      RC.player.burn(d[0], d[1]);
      return;
    }
    if (kind === 'blast') {
      own.blast({ x: d[0], y: d[1], z: d[2] }, d[3], d[4], undefined,
        only ? only.map(bodyAt).filter(Boolean) : undefined);
      return;
    }
    if (kind === 'furniture' || kind === 'bunker') {
      if (own[kind]) own[kind]({ x: d[0], y: d[1], z: d[2] }, d[3], d[4], only);
      return;
    }
    if (kind === 'bunkerHit') {
      /* a car against the bunker: [x, y, z, nx, nz, joules] */
      if (own.bunkerHit) own.bunkerHit({ x: d[0], y: d[1], z: d[2] }, { x: d[3], z: d[4] }, d[5]);
      return;
    }
    if (kind === 'wave') {
      /* the dedicated city's: its warhead's front has got to building d[3] */
      var reached = bodyAt(d[3]), at = { x: d[0], y: d[1], z: d[2] };
      if (!reached) return;
      var force = RC.warheadWave.blow(at, reached);
      own.blast(at, force[0], force[1], undefined, [reached]);
      return;
    }
    var body = solid(d[0]);
    if (!body) return;
    if (kind === 'breach') {
      if (own.open) own.open(body, d.slice(1));
      return;
    }
    if (kind === 'hit') own.hit(body, { x: d[1], z: d[2], nx: d[3], nz: d[4] }, d[5], null, null, d[6] || undefined);
    else if (kind === 'porch') own.porch(body, { x: d[1], z: d[2], nx: d[3], nz: d[4] }, d[5]);
    else if (kind === 'post') own.post(body, d[1], d[2], { nx: d[3], nz: d[4] });
    else if (kind === 'column') own.column(body, d[1], d[2]);
    else if (kind === 'rotor') {
      own.rotor(body, new THREE.Vector3(d[1], d[2], d[3]), new THREE.Vector3(d[4], d[5], d[6]), d[7], d[8]);
    }
  }

  /* A guest asks the host instead of doing it: true when he did. */
  function forward(kind, d, spared) {
    if (!guest()) return false;
    RC.lan.send('blow', spared >= 0 ? [kind, d, spared] : [kind, d]);
    return true;
  }

  function wrap() {
    var damage = RC.buildingDamage;
    ['blast', 'hit', 'porch', 'post', 'column', 'rotor', 'clear'].forEach(function (name) { own[name] = damage[name]; });
    damage.blast = function (p, radius, joules, sees, among) {
      var d = [p.x, p.y, p.z, radius, joules];
      /* not the building the jet that bursts here flew into (blast-effects.js) */
      if (guest()) return forward('blast', d, sees && sees.spared ? RC.buildingRegistry.idOf(sees.spared) : -1), 0;
      /* which buildings it reached, to forget one that is mended again */
      var reached = [];
      var count = own.blast(p, radius, joules, function (body, near) {
        var yes = !sees || sees(body, near), i = yes ? RC.buildingRegistry.idOf(body) : -1;
        if (i >= 0 && reached && reached.indexOf(i) < 0) {
          reached.push(i);
          /* too many to name: everything in reach, then */
          if (reached.length > 100 && !sees) reached = null;
          else if (reached.length > 100) reached.pop();
        }
        return yes;
      }, among);
      note('blast', d, reached);
      return count;
    };
    damage.hit = function (obj, c, speed, spot, painted, mass) {
      /* below this every wall holds, those between rooms too: scraping
         along one is not news */
      var d = speed >= 2.5 ? [RC.buildingRegistry.idOf(obj), c.x, c.z, c.nx, c.nz, speed, mass || 0] : null;
      if (d && d[0] >= 0 && forward('hit', d)) return;
      own.hit(obj, c, speed, spot, painted, mass);
      if (d && d[0] >= 0) note('hit', d);
    };
    damage.porch = function (home, c, speed) {
      var d = [RC.buildingRegistry.idOf(home), c.x, c.z, c.nx, c.nz, speed];
      if (d[0] >= 0 && speed >= 4 && forward('porch', d)) return;
      var result = own.porch(home, c, speed);
      if (d[0] >= 0 && speed >= 4) note('porch', d);
      return result;
    };
    damage.post = function (home, i, joules, c) {
      var d = [RC.buildingRegistry.idOf(home), i, joules, c.nx, c.nz];
      if (d[0] >= 0 && forward('post', d)) return 0;
      var cost = own.post(home, i, joules, c);
      if (cost && d[0] >= 0) note('post', d);
      return cost;
    };
    damage.column = function (body, i, joules) {
      /* what the column shrugs off is not news */
      if (joules <= damage.shrug) return 0;
      var d = [RC.buildingRegistry.idOf(body), i, joules];
      if (d[0] >= 0 && forward('column', d)) return 0;
      var was = damage.version(), cost = own.column(body, i, joules);
      /* worn counts too, not only broken */
      if (d[0] >= 0 && damage.version() !== was) note('column', d);
      return cost;
    };
    damage.rotor = function (obj, p, n, energy, torn) {
      var d = [RC.buildingRegistry.idOf(obj), p.x, p.y, p.z, n.x, n.y, n.z, energy, torn || 0];
      if (d[0] >= 0 && forward('rotor', d)) return;
      own.rotor(obj, p, n, energy, torn);
      if (d[0] >= 0) note('rotor', d);
    };
    /* a new town, so a new list */
    damage.clear = function () {
      own.clear();
      moved = [];
      if (guest()) {
        seen.epoch = seen.next = 0;
        seen.asked = false;
        show([]);   /* the host says again what burns */
        RC.lan.send('again', 1);
      } else {
        log = [];
        sent = {};
        epoch++;
        /* at once: the next blow may be long in coming */
        RC.lan.send('fresh', epoch);
      }
    };
    var mending = RC.buildingRestoration;
    if (mending) {
      own.restore = mending.restore;
      mending.restore = function (body) {
        if (!own.restore(body)) return false;
        if (RC.armyBunker && body === RC.armyBunker.site) {
          if (!guest()) mendedBunker();
          return true;
        }
        var i = RC.buildingRegistry.idOf(body);
        if (i >= 0 && !guest()) {
          if (RC.lanStructural) RC.lanStructural.forget(log, i, body, function (n) {
            return bodyAt(n) === body;
          });
          note('restore', [i]);
        }
        return true;
      };
    }
    /* A car through a timber wall. A guest has the hole at once, for he is
       driving into it; the list brings it back and it is already there. */
    var breach = RC.vehicleBreach;
    if (breach) {
      own.open = breach.open;
      breach.open = function (shell, d) {
        if (!own.open(shell, d)) return false;
        var full = [RC.buildingRegistry.idOf(shell)].concat(d);
        if (full[0] >= 0 && !forward('breach', full)) note('breach', full);
        return true;
      };
    }
    /* The host's warhead: where it went off and when. It is told how long
       ago as it is sent, so a friend who comes late gets only what stays. */
    var wave = RC.warheadWave;
    if (wave) {
      var start = wave.start;
      wave.start = function (at, looks, age) {
        start(at, looks, age);
        if (!looks && !guest()) note('warhead', [at.x, at.y, at.z, performance.now()]);
      };
    }
    /* A parked car put on its side or thrown aside by a blast. Friends have
       it where the map does, so they are told by that spot where it ended up. */
    var roll = RC.vehicleRoll;
    if (roll) {
      var topple = roll.topple;
      roll.topple = function (mesh, side) {
        var over = topple(mesh, side);
        if (over && !guest()) follow(mesh);
        return over;
      };
    }
    if (RC.car && RC.car.blast) {
      var thrown = RC.car.blast;
      RC.car.blast = function () {
        thrown.apply(this, arguments);
        if (guest()) return;
        RC.player.props.forEach(function (p) {
          if (p.kind === 'parked' && RC.car.sliding(p.mesh)) follow(p.mesh);
        });
      };
    }
    /* what a blast also does, by a plan of its own: the host decides */
    [['furniture', RC.furnitureImpact], ['bunker', RC.armyBunker]].forEach(function (also) {
      var kind = also[0], part = also[1];
      if (!part) return;
      own[kind] = part.blast;
      part.blast = function (p, radius, joules) {
        var d = [p.x, p.y, p.z, radius, joules];
        if (forward(kind, d)) return;
        var open = own[kind](p, radius, joules);
        note(kind, d, kind === 'bunker' ? open : undefined);
      };
    });
    /* a car against the bunker: the host says what the blow wore */
    var army = RC.armyBunker;
    if (army && army.carHit) {
      own.bunkerHit = army.carHit;
      army.carHit = function (at, normal, joules) {
        var d = [at.x, at.y, at.z, normal.x, normal.z, joules];
        if (forward('bunkerHit', d)) return;
        own.bunkerHit(at, normal, joules);
        note('bunkerHit', d);
      };
    }
  }

  /* one who comes later is not shown the blows on a bunker since mended */
  function mendedBunker() {
    log.forEach(function (op, n) {
      if (op[0] === 'bunker' || op[0] === 'bunkerHit') log[n] = ['skip', []];
    });
    note('restore', [BUNKER]);
  }

  /* A parked car of the map burnt out: friends are told by its spot there. */
  function burnt(e) {
    if (guest()) return;
    var mesh = e.detail.mesh;
    var prop = RC.player.props.filter(function (p) { return p.mesh === mesh && p.kind === 'parked'; })[0];
    var entry = prop ? prop.entry : mesh.parent && mesh.parent.name === 'world' &&
      ((RC.data && RC.data.parkedCars) || []).filter(function (p) {
        return Math.abs(p.x - mesh.position.x) < 0.75 && Math.abs(p.z - mesh.position.z) < 0.75;
      })[0];
    if (entry) note('burnt', [entry.x, entry.z]);
  }

  function follow(mesh) {
    if (moved.indexOf(mesh) < 0) moved.push(mesh);
  }

  /* one the host left lying is back on its spot (vehicle-respawn.js) */
  function retired(e) {
    if (!guest()) note('retired', [e.x, e.z]);
  }

  /* told once it lies still */
  function parked() {
    moved = moved.filter(function (mesh) {
      var prop = RC.player.props.filter(function (p) { return p.mesh === mesh && p.kind === 'parked'; })[0];
      if (!prop) return false;
      if (RC.car.sliding(mesh) || RC.vehicleRoll.moving(mesh)) return true;
      var at = RC.vehicleRoll.base(mesh);
      note('parked', [prop.entry.x, prop.entry.z].concat(at ? [at.x, at.z, at.h, at.side] :
        [mesh.position.x, mesh.position.z, mesh.rotation.y, 0]));
      return false;
    });
  }

  /* the host's building fires, shown on a guest: [x, z, size] each */
  function show(list) {
    if (!RC.fire) return;
    var key = JSON.stringify;
    var now = list.map(key), had = shown.map(key);
    shown.forEach(function (f) { if (now.indexOf(key(f)) < 0) RC.fire.extinguish(f[0], f[1]); });
    list.forEach(function (f) { if (had.indexOf(key(f)) < 0) RC.fire.ignite(f[0], f[1], f[2]); });
    shown = list;
  }

  function fires() {
    var list = RC.emergency ? RC.emergency.fires() : [];
    var key = JSON.stringify(list);
    if (key !== burning) {
      burning = key;
      RC.lan.send('fires', list);
    }
  }

  /* a guest's town as new */
  function wipe() {
    show([]);
    if (RC.player && RC.player.standBack) RC.player.standBack();
    own.clear();
    if (RC.furnitureImpact) RC.furnitureImpact.clear();
    if (RC.armyBunker) RC.armyBunker.mend();
    if (RC.warheadWave) RC.warheadWave.reset();
    if (RC.warheadEffects) RC.warheadEffects.reset();
  }

  /* ---- what comes over the wire ---- */

  function numbers(a, length) {
    return Array.isArray(a) && a.length === length && a.every(function (v) {
      return typeof v === 'number' && Math.abs(v) <= 1e8;
    });
  }

  function blow(kind, d) {
    return Object.prototype.hasOwnProperty.call(SIZE, kind) && numbers(d, SIZE[kind]) &&
      /* which building, and which of its columns */
      !(/^(hit|porch|post|column|rotor|breach)$/.test(kind) && !(Number.isInteger(d[0]) && d[0] >= 0)) &&
      !(kind === 'post' && !(Number.isInteger(d[1]) && d[1] >= 0 && d[1] < 64)) &&
      !(kind === 'column' && !(Number.isInteger(d[1]) && d[1] >= 0 && d[1] < 1024)) &&
      /* no bigger than the biggest bomb */
      !(/^(blast|furniture|bunker)$/.test(kind) && (d[3] > 520 || d[4] > 2200000)) &&
      /* a car's blow on the bunker: no harder than a crash can be */
      !(kind === 'bunkerHit' && (d[5] > 200000 || Math.hypot(d[3], d[4]) > 1.5)) &&
      /* no wider than an aeroplane's body tears */
      !(kind === 'rotor' && !(d[8] >= 0 && d[8] <= 4.5)) &&
      /* no wider than a long car sideways */
      !(kind === 'breach' && !(d[3] - d[2] > 0 && d[3] - d[2] < 8));
  }

  function validOp(m) {
    if (!Array.isArray(m) || m.length < 4 || !numbers(m.slice(0, 2), 2) || !blow(m[2], m[3])) return null;
    var only = m[4];
    if (only !== undefined && only !== null &&
        !(Array.isArray(only) && only.length <= 100 && numbers(only, only.length))) return null;
    return m;
  }

  function receive(m) {
    if (!guest()) return;
    if (m[0] !== seen.epoch) {
      if (m[1] !== 0) return ask();
      wipe();
      seen.epoch = m[0];
      seen.next = 0;
    }
    if (m[1] < seen.next) return;
    if (m[1] > seen.next) return ask();
    seen.next++;
    seen.asked = false;
    apply(m[2], m[3], m[4]);
  }

  /* one was lost on the way: from there again */
  function ask() {
    if (seen.asked) return;
    seen.asked = true;
    RC.lan.send('again', 1);
    if (seen.next) RC.lan.send('from', seen.next);
  }

  /* ---- each frame ---- */

  function pickups() {
    var left = RC.weapons && RC.weapons.spots ? RC.weapons.spots() : [];
    var key = left.map(function (s) { return s > 0 ? 1 : 0; }).join('');
    if (key !== taken) {
      taken = key;
      RC.lan.send('spots', left.map(Math.ceil));
    }
  }

  /* the shotgun, SMG and rifle keep their own places */
  function longGuns() {
    var left = RC.extraWeapons ? RC.extraWeapons.spots() : [];
    var key = left.map(function (s) { return s > 0 ? 1 : 0; }).join('');
    if (key !== guns) {
      guns = key;
      RC.lan.send('guns', left.map(Math.ceil));
    }
  }

  function update(dt) {
    if (moved.length) parked();
    if (!RC.lan.id) return;
    elapsed += dt;
    if (elapsed < PERIOD) return;
    since += elapsed;
    elapsed = 0;
    if (!dedicated()) {            /* there the server keeps them */
      pickups();
      longGuns();
    }
    if (RC.lan.role !== 'host') return;
    fires();
    RC.lan.peers.forEach(function (id) {
      var n = sent[id] || 0, end = Math.min(log.length, n + BATCH);
      for (; n < end; n++) {
        var op = log[n];
        if (op[0] === 'warhead') {
          op = [op[0], op[1].slice(0, 3).concat(Math.round((performance.now() - op[1][3]) / 1000))];
        }
        RC.lan.send('op', [epoch, n].concat(op), id);
      }
      sent[id] = n;
    });
    if (since >= CLOCK && RC.daycycle) {
      since = 0;
      RC.lan.send('clock', Math.round(RC.daycycle.time() * 10) / 10);
    }
  }

  var ASKS = 200;                  /* ms before asking for the same one again */
  var asked = {};

  function dedicated() { return !!(RC.lan && RC.lan.id && RC.lan.dedicated); }

  /* true: a dedicated city decides, so do not take it here */
  function pickUp(kind, i) {
    if (!dedicated()) return false;
    var key = kind + ':' + i, now = performance.now();
    if (!(now - asked[key] < ASKS)) {
      asked[key] = now;
      RC.lan.send('pickup', [kind, i]);
    }
    return true;
  }

  function init() {
    window.addEventListener('rc:vehicle-destroyed', burnt);
    var lan = RC.lan;
    wrap();
    lan.define('op', { valid: validOp });
    lan.define('alarm', { valid: function (d) {
      return Array.isArray(d) && d.length === 2 && typeof d[0] === 'string' && d[0].length <= 48 &&
        d[1] >= 0 && d[1] < 600 ? d : null;
    } });
    lan.on('alarm', function (d) { if (lan.dedicated && RC.burglary) RC.burglary.remote(d[0], d[1]); });
    lan.define('blow', { valid: function (m) { return Array.isArray(m) && blow(m[0], m[1]) ? m : null; } });
    lan.define('again', { valid: function (d) { return d === 1 ? d : null; } });
    lan.define('from', { valid: function (d) { return Number.isSafeInteger(d) && d >= 0 ? d : null; } });
    lan.define('clock', { valid: function (d) { return typeof d === 'number' && d >= 0 && d < 1e8 ? d : null; } });
    lan.define('pickup', { valid: function (d) {
      return Array.isArray(d) && d.length === 2 && (d[0] === 0 || d[0] === 1) &&
        Number.isInteger(d[1]) && d[1] >= 0 && d[1] < 60 ? d : null;
    } });
    lan.on('pickup', function (d) {
      if (!lan.dedicated) return;
      var owner = d[0] ? RC.extraWeapons : RC.weapons;
      if (owner) owner.handOver(d[1]);
    });
    lan.define('spots', { relay: true, valid: function (d) {
      return Array.isArray(d) && d.length <= 60 && numbers(d, d.length) ? d : null;
    } });
    lan.define('fresh', { valid: function (e) { return Number.isSafeInteger(e) && e > 0 ? e : null; } });
    lan.on('fresh', function (e) {
      if (!guest() || e === seen.epoch) return;
      wipe();
      seen = { epoch: e, next: 0, asked: false };
    });
    lan.define('guns', { relay: true, valid: function (d) {
      return Array.isArray(d) && d.length <= 10 && numbers(d, d.length) ? d : null;
    } });
    lan.on('guns', function (left) { if (RC.extraWeapons) RC.extraWeapons.takeSpots(left); });
    lan.define('fires', { valid: function (d) {
      return Array.isArray(d) && d.length <= 20 &&
        d.every(function (f) { return numbers(f, 3) && f[2] > 0 && f[2] <= 20; }) ? d : null;
    } });
    lan.on('fires', function (list) { if (guest()) show(list); });
    lan.on('op', receive);
    lan.on('blow', function (m) {
      /* only the host sets one off */
      if (lan.role !== 'host' || m[0] === 'warhead' || m[0] === 'wave' || m[0] === 'parked' || m[0] === 'burnt' ||
          m[0] === 'restore' || m[0] === 'retired' || m[0] === 'skip') return;
      var d = m[1];
      if (m[0] === 'blast') {
        var at = { x: d[0], y: d[1], z: d[2] };
        var spared = m[2] >= 0 ? bodyAt(m[2]) : null;
        RC.buildingDamage.blast(at, d[3], d[4], RC.blast && function (body, near) {
          return body !== spared && RC.blast.clear(at, near, body);
        });
      }
      /* the host's own blow on it notes what it left open */
      else if (m[0] === 'bunker' && RC.armyBunker) {
        RC.armyBunker.blast({ x: d[0], y: d[1], z: d[2] }, d[3], d[4]);
      }
      else {
        apply(m[0], d);
        note(m[0], d);
      }
    });
    /* he started over: the whole list again, unless he then names a place */
    lan.on('again', function (d, from) {
      if (lan.role !== 'host') return;
      sent[from] = 0;
      burning = '';
    });
    lan.on('from', function (n, from) { if (lan.role === 'host') sent[from] = Math.min(n, log.length); });
    lan.on('clock', function (t) { if (guest() && RC.daycycle) RC.daycycle.setTime(t); });
    lan.on('spots', function (left) { if (RC.weapons && RC.weapons.takeSpots) RC.weapons.takeSpots(left); });
    lan.on('join', function (id) {
      sent[id] = 0;
      taken = guns = burning = '';
      /* at once: he must not watch clear skies over a storm meanwhile */
      if (lan.role === 'host' && RC.daycycle) lan.send('clock', Math.round(RC.daycycle.time() * 10) / 10, id);
    });
    lan.on('leave', function (id) { delete sent[id]; });
    lan.on('welcome', function () {
      RC.save.hold();
      wipe();
      seen = { epoch: 0, next: 0, asked: false };
      taken = guns = '';
    });
    lan.on('end', function () {
      sent = {};
      taken = guns = burning = '';
      if (!seen.epoch && !RC.save.held()) return;
      /* his own town and his own purse again */
      seen = { epoch: 0, next: 0, asked: false };
      RC.save.release();
      wipe();
      log = [];
      epoch++;
    });
  }

  /* blow: also what the dedicated server accepts (lan-host/dedicated/) */
  return { init: init, retired: retired, update: update, blow: blow, pickUp: pickUp };
})();
