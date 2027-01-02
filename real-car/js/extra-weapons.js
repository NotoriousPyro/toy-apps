/* Real Car — js/extra-weapons.js: the pump shotgun, the compact SMG and the
 * scoped rifle: how each handles, what is left in it and where it lies.
 * weapons.js fires them down the same path as the pistol, so hits, car
 * damage and police reports are the pistol's rules.
 *
 * RC.extraWeapons.GUNS[id]   handling: interval ms, pellets, cone (rad)...
 * .ammo(id)                  { owned, mag, reserve, reloading, ... } (live)
 * .grant(id) .collect(id) .empty() .reload(id) .update(dt, heldId)
 * .pickups(dt, scene, player) .pose(body, id, aim)  */
window.RC = window.RC || {};
RC.extraWeapons = (function () {
  'use strict';

  /* interval ms between shots, reload s (per shell where `shells`), give:
     spare rounds in one pickup, hip/aimed: half angle the shot strays. */
  var GUNS = {
    shotgun: { name: 'Shotgun', key: 'Digit6', label: 'Shells', mag: 6, cap: 30, give: 12,
      interval: 900, reload: 0.55, shells: true, pellets: 8, hip: 0.06, aimed: 0.042,
      damage: 5, range: 60, where: 'by the corner shop' },
    smg: { name: 'SMG', key: 'Digit7', label: 'SMG', mag: 30, cap: 150, give: 60,
      interval: 85, reload: 1.8, auto: true, pellets: 1, hip: 0.035, aimed: 0.014,
      damage: 7, range: 150, where: 'by the park' },
    rifle: { name: 'Rifle', key: 'Digit8', label: 'Rifle', mag: 5, cap: 25, give: 10,
      interval: 1400, reload: 2.6, scope: 14, pellets: 1, hip: 0.045, aimed: 0,
      damage: 45, range: 600, where: 'by the blue house' }
  };
  var IDS = Object.keys(GUNS);
  /* on the pavement, across town from one another */
  var SPOTS = { shotgun: [-393, -131], smg: [-487, -192], rifle: [-158, -491] };
  var RETURN = 60;                   /* s until a taken one lies there again */

  var stock = {}, stands = [], props = {};

  function fresh() { return { owned: false, mag: 0, reserve: 0, reloading: false, t: 0 }; }
  IDS.forEach(function (id) { stock[id] = fresh(); });

  function ammo(id) {
    var s = stock[id], g = GUNS[id];
    s.magSize = g.mag;
    s.reserveCap = g.cap;
    return s;
  }

  /* everything, as from the cheat */
  function grant(id) {
    var s = stock[id];
    s.owned = true;
    s.mag = GUNS[id].mag;
    s.reserve = GUNS[id].cap;
    s.reloading = false;
  }

  /* one found lying: the first is loaded, later ones are spare rounds */
  function collect(id) {
    var s = stock[id], g = GUNS[id];
    if (!s.owned) {
      s.owned = true;
      s.mag = g.mag;
      s.reserve = Math.min(g.cap, s.reserve + g.give);
      return true;
    }
    if (s.reserve >= g.cap) return false;
    s.reserve = Math.min(g.cap, s.reserve + g.give);
    return true;
  }

  /* whether collect would give him anything */
  function wants(id) { return !stock[id].owned || stock[id].reserve < GUNS[id].cap; }

  /* a dedicated city gives these out and restocks them (lan/state.js) */
  function cityStocks() { return !!(RC.lan && RC.lan.id && RC.lan.dedicated); }

  /* the city's answer to RC.lanState.pickUp: the one at place i is his */
  function grantStand(i) {
    var s = stands[i];
    if (!s) return;
    collect(s.id);
    s.wait = RETURN;
    s.mesh.visible = false;
    if (RC.hud) RC.hud.flash(collected(s.id));
  }

  function empty() {
    IDS.forEach(function (id) { stock[id] = fresh(); });
  }

  function reload(id) {
    var s = stock[id], g = GUNS[id];
    if (!s.owned || s.reloading || s.mag >= g.mag || s.reserve <= 0) return false;
    s.reloading = true;
    s.t = g.reload;
    return true;
  }

  /* Only the one in his hands goes on reloading. */
  function update(dt, held) {
    IDS.forEach(function (id) {
      var s = stock[id], g = GUNS[id];
      if (!s.reloading) return;
      if (id !== held) { s.reloading = false; return; }
      s.t -= dt;
      if (s.t > 0) return;
      var move = Math.min(g.shells ? 1 : g.mag - s.mag, s.reserve);
      s.mag += move;
      s.reserve -= move;
      s.reloading = !!g.shells && s.mag < g.mag && s.reserve > 0;
      s.t = s.reloading ? g.reload : 0;
    });
  }

  /* ---- lying about town ---- */

  function pickups(dt, scene, player) {
    var models = RC.models && RC.models.extraWeapons;
    if (!scene || !models) return null;
    if (!stands.length) {
      IDS.forEach(function (id) {
        var mesh = models.pickup(id), x = SPOTS[id][0], z = SPOTS[id][1];
        mesh.position.set(x, RC.car.groundHeight(x, z), z);
        scene.add(mesh);
        if (RC.launcherGuide) RC.launcherGuide.tag(mesh, GUNS[id].name.toUpperCase());
        stands.push({ id: id, mesh: mesh, wait: 0 });
      });
    }
    var taken = null;
    stands.forEach(function (s, i) {
      if (s.wait > 0) {
        if (cityStocks()) return;
        s.wait -= dt;
        if (s.wait <= 0) s.mesh.visible = true;
        return;
      }
      var p = s.mesh.position;
      if (player.mode !== 'foot' || RC.player.down || Math.abs(player.pos.y - p.y) > 1.5 ||
          Math.hypot(player.pos.x - p.x, player.pos.z - p.z) > 1.3 || !wants(s.id) ||
          RC.lanState && RC.lanState.pickUp(1, i) || !collect(s.id)) return;
      s.wait = RETURN;
      s.mesh.visible = false;
      taken = s.id;
    });
    return taken;
  }

  /* what to do with the one just picked up */
  function collected(id) {
    var g = GUNS[id];
    return g.name + ' collected: ' + (RC.player.touch() && !document.body.classList.contains('keys-play')
      ? 'hold the weapon button to choose it'
      : 'press ' + g.key.replace('Digit', '') + ', or hold Q to choose it');
  }

  /* the flash at the mouth of a long gun: a round glow, not the bare square */
  var glow = null;
  function glowMap() {
    if (glow || typeof document === 'undefined') return glow;
    var c = document.createElement('canvas');
    c.width = c.height = 64;
    var g = c.getContext('2d');
    if (!g) return null;
    var d = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    d.addColorStop(0, 'rgba(255,250,225,1)');
    d.addColorStop(0.3, 'rgba(255,214,120,0.8)');
    d.addColorStop(1, 'rgba(255,150,40,0)');
    g.fillStyle = d;
    g.fillRect(0, 0, 64, 64);
    return (glow = new THREE.CanvasTexture(c));
  }

  function armed(gun, id) {
    var flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowMap(), transparent: true,
      depthWrite: false, blending: THREE.AdditiveBlending }));
    flash.scale.setScalar(id === 'shotgun' ? 0.3 : 0.18);
    flash.visible = false;
    flash.userData.weaponEffect = true;
    gun.userData.muzzle.add(flash);
    gun.userData.flash = flash;
    return gun;
  }

  /* ---- in his hands ---- */

  function prop(id) {
    if (props[id]) return props[id];
    var gun = props[id] = RC.models.extraWeapons.make(id);
    gun.userData.ownPlayer = true;
    armed(gun, id);
    return gun;
  }

  /* id null: all put away. aim: its world rotation while raised. */
  function pose(body, id, aim) {
    IDS.forEach(function (k) { if (props[k]) props[k].visible = false; });
    if (!id) return null;
    var gun = prop(id), local = null;
    if (aim) local = body.rig.spine.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(aim);
    gun.visible = true;
    gun.userData.sighted = !!aim;
    RC.models.extraWeapons.hold(body, gun, !!aim, 1, local);
    return gun;
  }

  if (RC.weapons && RC.weapons.registerInventoryItem) {
    IDS.forEach(function (id) {
      RC.weapons.registerInventoryItem(id, function () { grant(id); });
    });
  }

  return {
    GUNS: GUNS, IDS: IDS, ammo: ammo, grant: grant, collect: collect, empty: empty,
    reload: reload, update: update, pickups: pickups, collected: collected, pose: pose, prop: prop, armed: armed,
    owned: function (id) { return !!(stock[id] && stock[id].owned); },
    /* for a LAN game (lan/state.js): seconds each one stays taken */
    spots: function () { return stands.map(function (s) { return Math.max(0, s.wait); }); },
    handOver: grantStand,
    takeSpots: function (left) {
      if (left.length !== stands.length) return;
      stands.forEach(function (s, i) {
        if (left[i] <= 0 && cityStocks()) {
          s.wait = 0;
          s.mesh.visible = true;
        }
        if (left[i] <= 0 || s.wait > 0) return;
        s.wait = left[i];
        s.mesh.visible = false;
      });
    },
    stand: function (id) {
      var s = stands.filter(function (o) { return o.id === id; })[0];
      return s ? s.mesh.position : null;
    }
  };
})();
