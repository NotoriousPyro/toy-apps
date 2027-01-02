/* Real Car — js/host-spawn-vehicles.js: drivable spares in the host's
 * Spawn menu (Settings → Cheats → Spawn → Spare sedan / motorbike /
 * helicopter).
 *
 * The picker itself is host-spawn.js's: it chooses a clear spot in front
 * of the host and forwards it here. This module checks what a pickup
 * never needs — the whole vehicle footprint, and for a helicopter the
 * rotor disc — refuses indoor or blocked places, and puts down an empty,
 * usable vehicle: a car or bike stands as one of the player's own props
 * (kind 'traffic', so the unattended cleanup of vehicle-respawn.js takes
 * it away after five minutes like any car left lying), a helicopter joins
 * the flight list with its home at its own spot, so no map pad moves and
 * nothing is owned or saved.
 *
 * Each spare carries a session id, never used twice. In a LAN game only
 * the host creates them (host-spawn.js refuses guests); he tells the
 * friends, who put the same vehicle down with the same id, and re-tells
 * them to a friend who joins late. While a friend drives a spare car,
 * their copy (lan/vehicles.js) is drawn and our own stands aside, the
 * way lan/bikes.js puts the town's motorbike away; where he gets out,
 * ours stands again and the copy is forgotten. A helicopter a friend
 * flies is already replicated by lan/aircraft.js, which numbers the
 * craft in list order — spares are only ever appended, in id order, so
 * the numbers stay the same on every machine (and stop at its limit).
 *
 * Loads after host-spawn.js; init() is called from lan/world.js like the
 * other LAN modules, update(dt) from app.js beside vehicleRespawn.
 *
 * RC.hostSpawnVehicles = { init(), update(dt), list() } */
window.RC = window.RC || {};
RC.hostSpawnVehicles = (function () {
  'use strict';

  var NETBASE = 100000;          /* wire ids of spares, clear of traffic's */
  var CRAFTMAX = 8;               /* lan/aircraft.js numbers craft below 8 */
  var ROTOR = 5.4;                /* m, helicopter rotor radius + margin */
  var SIZES = { car: { hx: 1.05, hz: 2.45, r: 2.7 },
    bike: { hx: 0.45, hz: 1.15, r: 1.3 }, heli: { hx: 1.6, hz: 3.2, r: ROTOR } };
  var KINDS = ['car', 'bike', 'heli'];
  var DISTANCES = { car: [5, 6.5, 8, 10, 4, 12], bike: [3.5, 4.5, 5.5, 7, 3, 8],
    heli: [8, 10, 12, 14, 6, 16] };

  var spares = [], next = 1;

  function lan() { return RC.lan && RC.lan.id ? RC.lan : null; }
  function host() { return !!lan() && lan().role === 'host'; }
  function myId() { return lan() ? lan().id : 0; }
  function scene() { return RC.core && RC.core.scene; }
  function cm(v) { return Math.round(v * 100); }
  function mrad(v) { return Math.round(Math.atan2(Math.sin(v), Math.cos(v)) * 1000); }

  function props() { return (RC.player && RC.player.props) || []; }
  function floorAt(x, z) { return RC.player && RC.player.floor ? RC.player.floor(x, z) : 0; }

  /* ---- where it may stand ---- */

  function indoors(x, z) {
    var p = { x: x, z: z };
    return !!(RC.homes && RC.homes.active ||
      RC.hospitalFloors && RC.hospitalFloors.active ||
      RC.hospital && RC.hospital.inLobby && RC.hospital.inLobby(p) ||
      RC.armyBunker && RC.armyBunker.inside && RC.armyBunker.inside(p));
  }

  /* inside a solid's own footprint, whatever way it stands */
  function inSolid(x, z, margin, minTop) {
    var near = (RC.car && RC.car.solidsNear) ? RC.car.solidsNear(x, z, 3) : [];
    return near.some(function (s) {
      if (minTop !== undefined && s.maxY !== undefined && s.maxY <= minTop) return false;
      var dx = x - s.x, dz = z - s.z;
      return Math.abs(dx * s.cos - dz * s.sin) < s.hx + margin &&
        Math.abs(dx * s.sin + dz * s.cos) < s.hz + margin;
    });
  }

  /* another vehicle or person within pad + its own reach */
  function taken(x, z, pad) {
    function far(o, reach) {
      return !o || Math.hypot(o.x - x, o.z - z) >= pad + reach;
    }
    var others = ((RC.traffic && RC.traffic.vehicles) || [])
      .concat((RC.traffic && RC.traffic.wrecks) || []);
    for (var i = 0; i < others.length; i++) {
      var v = others[i];
      if (!v || v.dead || !v.mesh) continue;
      var size = v.mesh.userData && v.mesh.userData.size;
      if (!far(v.mesh.position, size ? Math.max(size.x, size.z) / 2 : 2.4)) return true;
    }
    var ps = props();
    for (var j = 0; j < ps.length; j++) {
      if (ps[j].mesh && !far(ps[j].mesh.position, 2.4)) return true;
    }
    var own = RC.car && RC.car.state;
    if (own && own.pos && RC.car.mesh && RC.car.mesh.visible && !far(own.pos, 2.4)) return true;
    if (RC.lanVehicles && RC.lanVehicles.meshes) {
      var hit = false;
      RC.lanVehicles.meshes(function (m) { if (!far(m.position, 2.4)) hit = true; });
      if (hit) return true;
    }
    var net = lan();
    if (net && RC.lanMotion) {
      for (var k = 0; k < net.peers.length; k++) {
        var w = RC.lanMotion.player(net.peers[k]);
        if (w && !far(w, 0.9)) return true;
      }
    }
    for (var s = 0; s < spares.length; s++) {
      var at = spares[s].mesh && spares[s].mesh.position;
      if (at && !far(at, SIZES[spares[s].kind].r)) return true;
    }
    return false;
  }

  /* the points a kind needs clear: its footprint, and for a helicopter
     the rotor disc (only what stands tall enough to meet the blades) */
  function samples(kind, x, z, h) {
    var s = SIZES[kind], out = [{ x: x, z: z, top: 0.5 }];
    var c = Math.cos(h), sn = Math.sin(h);
    [[-s.hx, -s.hz], [s.hx, -s.hz], [-s.hx, s.hz], [s.hx, s.hz],
      [0, -s.hz], [0, s.hz], [-s.hx, 0], [s.hx, 0]].forEach(function (p) {
      out.push({ x: x + p[0] * c + p[1] * sn, z: z - p[0] * sn + p[1] * c, top: 0.5 });
    });
    if (kind === 'heli') {
      for (var i = 0; i < 8; i++) {
        var a = i * Math.PI / 4;
        out.push({ x: x + Math.cos(a) * ROTOR, z: z + Math.sin(a) * ROTOR, top: 2.2 });
      }
    }
    return out;
  }

  /* level ground all over the footprint, as host-spawn.js asks of a spot */
  function level(kind, x, z, h) {
    var base = floorAt(x, z), pts = samples(kind, x, z, h);
    for (var i = 0; i < pts.length; i++) {
      if (Math.abs(floorAt(pts[i].x, pts[i].z) - base) > 0.6) return false;
    }
    return true;
  }

  function fits(kind, x, z, h) {
    if (indoors(x, z)) return false;
    if (!level(kind, x, z, h)) return false;
    var pts = samples(kind, x, z, h);
    for (var i = 0; i < pts.length; i++) {
      if (inSolid(pts[i].x, pts[i].z, 0.15, pts[i].top)) return false;
    }
    return !taken(x, z, SIZES[kind].r);
  }

  /* the walk there must be one he could take, as host-spawn.js checks */
  function reachable(x, z) {
    var me = RC.player && RC.player.state;
    if (!me || !me.pos || !RC.player.walk) return true;
    var to = { x: x, z: z };
    function walk() { RC.player.walk({ x: me.pos.x, z: me.pos.z }, to); }
    if (RC.homes && RC.homes.aside) RC.homes.aside(walk); else walk();
    return Math.hypot(to.x - x, to.z - z) <= 0.05;
  }

  /* ---- what gets put down ---- */

  function find(id) {
    for (var i = 0; i < spares.length; i++) if (spares[i].id === id) return spares[i];
    return null;
  }

  function propOf(mesh) {
    var ps = props();
    for (var i = 0; i < ps.length; i++) if (ps[i].mesh === mesh) return ps[i];
    return null;
  }

  function build(kind, id, colour, x, y, z, h) {
    var mesh = null;
    if (kind === 'car') {
      mesh = RC.traffic && RC.traffic.build ? RC.traffic.build('sedan', colour) : null;
      if (mesh) {
        if (!mesh.name || String(mesh.name).indexOf('sedan') < 0) mesh.name = 'spare-sedan';
        mesh.userData.colour = colour;
      }
    } else if (kind === 'bike') {
      mesh = RC.models && RC.models.motorbike && RC.models.motorbike.vehicle
        ? RC.models.motorbike.vehicle() : null;
      if (mesh && !mesh.name) mesh.name = 'motorbike';
    } else {
      mesh = RC.models && RC.models.helicopter && RC.models.helicopter.create
        ? RC.models.helicopter.create({}) : null;
    }
    if (!mesh) return null;
    mesh.position.set(x, y, z);
    mesh.rotation.y = h;
    mesh.userData.spare = id;
    if (kind !== 'heli') mesh.userData.net = NETBASE + id;
    var sc = scene();
    if (sc) sc.add(mesh);
    if (kind !== 'heli' && RC.parkedGround && RC.parkedGround.pose) RC.parkedGround.pose(mesh);
    return mesh;
  }

  /* one spare stands here, on this machine, with this session id */
  function place(kind, id, colour, x, y, z, h) {
    if (find(id)) return null;
    if (kind === 'heli' && lan() && RC.flight && RC.flight.crafts().length >= CRAFTMAX) return null;
    var mesh = build(kind, id, colour, x, y, z, h);
    if (!mesh) return null;
    var spare = { id: id, kind: kind, mesh: mesh, prop: null, stowed: false, drivenBy: 0 };
    if (kind === 'heli') {
      if (!RC.flight || typeof RC.flight.add !== 'function') {
        if (mesh.parent) mesh.parent.remove(mesh);
        return null;
      }
      spare.craft = RC.flight.add('heli', mesh);   /* home is this spot */
    } else {
      spare.prop = { mesh: mesh, kind: 'traffic', entry: null };
      props().push(spare.prop);
    }
    spares.push(spare);
    spares.sort(function (a, b) { return a.id - b.id; });
    return spare;
  }

  function dispose(spare) {
    var i = spares.indexOf(spare);
    if (i >= 0) spares.splice(i, 1);
    if (spare.kind === 'heli') {
      var list = RC.flight && RC.flight.crafts ? RC.flight.crafts() : [];
      var at = list.indexOf(spare.craft);
      if (at >= 0) list.splice(at, 1);
      /* its door ring is the scene's, not the mesh's: it goes too */
      var ring = spare.craft && spare.craft.ring;
      if (ring && ring.parent) ring.parent.remove(ring);
      if (spare.mesh.parent) spare.mesh.parent.remove(spare.mesh);
      return;
    }
    var prop = propOf(spare.mesh);
    if (prop && RC.player && RC.player.retire) {
      RC.player.retire({ mesh: spare.mesh, prop: prop, entry: null });
    } else if (spare.mesh.parent) {
      spare.mesh.parent.remove(spare.mesh);
    }
  }

  function clearAll() {
    spares.slice().forEach(dispose);
    spares = [];
  }

  /* ---- the picker ---- */

  function register(key, name, kind) {
    if (!RC.hostSpawn || typeof RC.hostSpawn.register !== 'function') return;
    RC.hostSpawn.register(key, {
      name: name,
      distances: DISTANCES[kind],
      count: function () {
        return spares.filter(function (s) { return s.kind === kind; }).length;
      },
      occupied: function (x, z, reach) {
        return spares.some(function (s) {
          var at = s.mesh && s.mesh.position;
          return at && Math.hypot(at.x - x, at.z - z) < Math.max(reach, SIZES[s.kind].r);
        });
      },
      spawn: function (at, heading) {
        /* host-spawn.js picked a clear centre; the whole vehicle must fit.
           Try it, then further out along the same heading. */
        var fx = -Math.sin(heading), fz = -Math.cos(heading);
        for (var step = 0; step <= 6; step += 2) {
          var x = at.x + fx * step, z = at.z + fz * step;
          if (!reachable(x, z) || !fits(kind, x, z, heading)) continue;
          var id = next++;
          var colour = kind === 'car' ? (id * 3) % 8 : 0;
          var y = floorAt(x, z);
          var spare = place(kind, id, colour, x, y, z, heading);
          if (!spare) return false;
          if (host()) {
            lan().send('spare', [id, KINDS.indexOf(kind), colour,
              cm(x), cm(y), cm(z), mrad(heading)]);
          }
          return true;
        }
        return false;
      }
    });
  }

  register('spare-sedan', 'Spare sedan', 'car');
  register('spare-bike', 'Spare motorbike', 'bike');
  register('spare-heli', 'Spare helicopter', 'heli');

  /* ---- a friend at the wheel ---- */

  /* their copy is drawn by lan/vehicles.js; our own stands aside, and
     where he gets out ours stands again and the copy is forgotten */
  function onRow(driver, r) {
    var net = r[7];
    if (typeof net !== 'number' || net < NETBASE) return;
    var spare = find(net - NETBASE);
    if (!spare || spare.kind === 'heli' || driver === myId()) return;
    if (r[6]) {
      if (spare.prop) {
        var ps = props(), at = ps.indexOf(spare.prop);
        if (at >= 0) ps.splice(at, 1);
        spare.prop = null;
      }
      spare.mesh.visible = false;
      spare.stowed = true;
      spare.drivenBy = driver;
    } else if (spare.stowed) {
      spare.mesh.position.set(r[2] / 100, r[3] / 100, r[4] / 100);
      spare.mesh.rotation.y = r[5] / 1000;
      spare.mesh.visible = true;
      if (!spare.mesh.parent && scene()) scene().add(spare.mesh);
      if (!propOf(spare.mesh)) {
        spare.prop = { mesh: spare.mesh, kind: 'traffic', entry: null };
        props().push(spare.prop);
      }
      spare.stowed = false;
      spare.drivenBy = 0;
      if (RC.lanVehicles && RC.lanVehicles.forget) RC.lanVehicles.forget(driver);
    }
  }

  /* ---- each frame ---- */

  function update(dt) {
    if (!spares.length) return;
    var ps = RC.player && RC.player.state;
    var me = ps ? ps.pos : null;
    for (var i = spares.length - 1; i >= 0; i--) {
      var s = spares[i];
      if (s.kind === 'heli' || s.stowed) continue;
      var driven = !!(ps && ps.mode === 'driving' && ps.car && ps.car.mesh === s.mesh);
      s.prop = propOf(s.mesh);
      /* phones draw each: keep the far ones out of the draw */
      if (me && !driven) {
        s.mesh.visible = Math.hypot(me.x - s.mesh.position.x, me.z - s.mesh.position.z) < 90;
      }
      if (!s.prop && !driven && !s.mesh.parent) {
        /* the unattended cleanup took it here (vehicle-respawn.js) */
        var id = s.id;
        dispose(s);
        if (host()) lan().send('sparegone', [id]);
      }
    }
  }

  /* ---- the wire ---- */

  function whole(a, low, high) {
    return Array.isArray(a) && a.length >= low && a.length <= high && a.every(function (v) {
      return Number.isInteger(v) && Math.abs(v) <= 1e7;
    });
  }

  function init() {
    var net = RC.lan;
    if (!net || typeof net.define !== 'function') return;
    net.define('spare', { valid: function (d) {
      return whole(d, 7, 7) && d[0] > 0 && d[1] >= 0 && d[1] < KINDS.length &&
        d[2] >= 0 && d[2] <= 1e6 ? d : null;
    } });
    net.define('sparegone', { valid: function (d) {
      return whole(d, 1, 1) && d[0] > 0 ? d : null;
    } });
    net.on('spare', function (d, from) {
      if (net.role !== 'guest' || from !== 1) return;
      place(KINDS[d[1]], d[0], d[2], d[3] / 100, d[4] / 100, d[5] / 100, d[6] / 1000);
    });
    net.on('sparegone', function (d, from) {
      if (net.role !== 'guest' || from !== 1) return;
      var spare = find(d[0]);
      if (spare) dispose(spare);
    });
    /* a friend at the wheel of a spare car: rows carry its wire id */
    net.on('drive', function (d, from) {
      if (net.role === 'guest' && from === 1 && d[0] !== net.id) onRow(d[0], d.slice(1));
    });
    net.on('car', function (r, from) {
      if (net.role === 'host') onRow(from, r);
    });
    net.on('join', function (peer) {
      if (!host()) return;
      spares.forEach(function (s) {
        var p = s.mesh.position;
        net.send('spare', [s.id, KINDS.indexOf(s.kind), s.mesh.userData.colour || 0,
          cm(p.x), cm(p.y), cm(p.z), mrad(s.mesh.rotation.y)], peer);
      });
    });
    net.on('welcome', clearAll);
    net.on('end', clearAll);
  }

  return { init: init, update: update,
    list: function () {
      return spares.map(function (s) {
        return { id: s.id, kind: s.kind, x: s.mesh.position.x, z: s.mesh.position.z };
      });
    } };
})();
