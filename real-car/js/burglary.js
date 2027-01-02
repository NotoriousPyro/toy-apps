/* Real Car — burglary: taking valuables in the houses of homes.js.
 *
 * RC.burglary = {
 *   update(dt)  once a frame while playing, and when play stops. Draws the
 *               hint line, runs the alarms, and takes the nearest thing when
 *               the interact key goes down
 *   hint()      the thing in reach as { name }, or null. For the HUD's
 *               action button, which only presses the key
 *   seen(home, pos)   true when somebody outside sees him there
 *   clear()     all alarms quiet, at every round start
 * }
 *
 * RC.loot keeps what is taken. A theft that somebody sees through a window,
 * or one while the alarm rings, costs one wanted star; any other is free.
 * The first theft in a house with an alarm starts its delay. Out of the
 * house before it rings, and it costs nothing. */
window.RC = window.RC || {};
RC.burglary = (function () {
  'use strict';

  var REACH = 1.25;                          /* m, from him to the thing */
  var ALARMED = { bungalow: true, ranch: true };
  var DELAY = 20, RINGS = 45;                /* s */
  var SIGHT = 25, HALF_VIEW = Math.PI / 3;   /* m; 120 degrees in all */
  var EYE = 1.55, CHEST = 1.25;              /* m above the ground, the floor */

  var alarms = {};         /* by house id: { home, left, ringing, sound } */
  var hintEl = null;
  var prevInteract = false, pressed = false;

  function playing() { return !RC.app || RC.app.getState() === 'play'; }

  function interactCode() {
    var keys = RC.data && RC.data.inputMap && RC.data.inputMap.keys;
    return (keys && keys.interact && keys.interact[0]) || 'KeyE';
  }

  function sound(name, a, b) {
    try {
      return RC.synth && RC.synth[name] ? RC.synth[name](a, b) : null;
    } catch (e) { return null; /* a broken sound never blocks */ }
  }

  function toHome(home, v) { return home.shell.worldToLocal(v.clone()); }

  function roomOf(data, x, z) {
    return data.rooms.filter(function (r) {
      return x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;
    })[0] || null;
  }

  /* the nearest thing left in his room */
  function target() {
    var home = RC.homes && RC.homes.active, ps = RC.player && RC.player.state;
    if (!home || home.commercial || !playing() || ps.mode !== 'foot' || RC.player.down ||
        (RC.arrest && RC.arrest.active) || (RC.weapons && RC.weapons.state.aiming)) return null;
    var level = RC.homes.level ? RC.homes.level() : 0;
    if (level === null) return null;         /* on the stairs */
    var data = level ? home.upper[level].userData : home.inside.userData;
    var at = toHome(home, ps.pos), room = roomOf(data, at.x, at.z), best = null, near = REACH;
    data.valuables.forEach(function (v, i) {
      var p = v.object.position, d = Math.hypot(p.x - at.x, p.z - at.z);
      if (!v.object.visible || d > near || roomOf(data, p.x, p.z) !== room) return;
      /* a floor that has been struck may no longer hold it */
      if (level && RC.buildingDamage && RC.buildingDamage.fallen(home.shell) && !RC.upperLoot.supported(home.upper[level], v)) {
        v.object.visible = false;
        return;
      }
      near = d;
      best = { home: home, level: level, index: i, valuable: v,
        house: level ? RC.upperLoot.key(home.id, level) : home.id };
    });
    return best;
  }

  function hint() {
    var t = target();
    return t ? { name: t.valuable.name } : null;
  }

  /* ---- who sees it ---- */

  /* a pedestrian or an officer who is up and about */
  function watches(o) {
    var u = o.userData;
    return o.visible && !u.shotDown && (u.walkerId !== undefined ||
      (o.name === 'return-fire-officer' && u.victimType === 'officer'));
  }

  /* From a to b, both in the house's own metres above its floor: walls and
     furniture block, the windows let the look through. */
  function clearSight(home, a, b, level) {
    var data = level ? home.upper[level].userData : home.inside.userData;
    var up = level ? data.floorY - home.shell.userData.floorY : 0;
    var windows = level ? data.windows : home.shell.userData.plan.windows;
    a = { x: a.x, y: a.y - up, z: a.z };
    b = { x: b.x, y: b.y - up, z: b.z };
    var plan = home.shell.userData.plan;
    var dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    /* a shut front door hides what is behind it */
    var t = (plan.front.z - a.z) / dz;
    if (!level && home.shell.userData.frontDoor.angle < 0.8 && t > 0 && t < 1 && Math.abs(a.x + dx * t - plan.front.x) < 0.5) return false;
    return !data.colliders.some(function (c) {
      var t0 = 0, t1 = 1;
      [[a.x, dx, c.x0, c.x1], [a.z, dz, c.z0, c.z1]].forEach(function (s) {
        if (Math.abs(s[1]) < 1e-6) {
          if (s[0] < s[2] || s[0] > s[3]) t1 = -1;
          return;
        }
        var n = (s[2] - s[0]) / s[1], m = (s[3] - s[0]) / s[1];
        t0 = Math.max(t0, Math.min(n, m));
        t1 = Math.min(t1, Math.max(n, m));
      });
      if (t0 > t1 || Math.min(a.y + dy * t0, a.y + dy * t1) > c.top) return false;
      var mid = (t0 + t1) / 2, x = a.x + dx * mid, y = a.y + dy * mid, z = a.z + dz * mid;
      return !windows.some(function (w) {
        var alongX = plan.outline.some(function (o) { return o[1] === w[1]; }) &&
          !plan.outline.some(function (o) { return o[0] === w[0]; });
        var along = alongX ? x - w[0] : z - w[1], off = alongX ? z - w[1] : x - w[0];
        return Math.abs(off) < 0.3 && Math.abs(along) < w[2] / 2 && y > w[4] && y < w[4] + w[3];
      });
    });
  }

  function seen(home, pos, level) {
    var floor = home.shell.userData.floorY, him = toHome(home, pos);
    him.y = CHEST + (level ? home.upper[level].userData.floorY - floor : 0);
    return RC.core.scene.children.find(function (o) {
      if (!watches(o)) return false;
      var dx = pos.x - o.position.x, dz = pos.z - o.position.z, d = Math.hypot(dx, dz);
      if (d > SIGHT) return false;
      var h = o.rotation.y;
      if (-Math.sin(h) * dx - Math.cos(h) * dz < Math.cos(HALF_VIEW) * d) return false;
      var eye = toHome(home, o.position);
      eye.y += EYE - floor;
      return clearSight(home, eye, him, level);
    });
  }

  /* ---- taking ---- */

  function take() {
    var t = target();
    if (!t) return;
    if (RC.lanLoot) RC.lanLoot.claim(t.house, t.index, function () { grab(t); });
    else grab(t);
  }

  function grab(t) {
    var v = t.valuable, home = t.home, pos = RC.player.state.pos, alarm = alarms[home.id];
    var ringing = !!alarm && alarm.ringing;
    var at = v.object.getWorldPosition(new THREE.Vector3());
    var before = RC.save.wallet();
    if (!RC.loot.add(v.kind, { item: v.name, house: t.house, index: t.index,
      at: { x: at.x, y: at.y, z: at.z, alarm: ringing } })) return;
    v.object.visible = false;
    sound('lootPickup', v.kind);
    var witness = seen(home, pos, t.level);
    if (ringing && !alarm.reported) {
      alarm.reported = true;
      RC.police.report('alarm', { x: pos.x, z: pos.z });
    } else if (!ringing) {
      var caller = witness && (RC.pedestrians.walking().find(function (w) {
        return w.root === witness;
      }) || { root: witness });
      RC.police.report('burglary', { x: pos.x, z: pos.z }, null, caller);
    }
    if (ALARMED[home.kind] && !alarm) {
      alarms[home.id] = { home: home, left: DELAY, ringing: false, sound: null };
      /* a dedicated city keeps its time, also when he leaves */
      if (RC.lan && RC.lan.id && RC.lan.dedicated) RC.lan.send('alarm', [home.id, 0]);
    }
    var got = v.kind === 'cash' ? '+$' + (RC.save.wallet() - before) : v.name + ' taken';
    RC.hud.flash(got + (witness ? ' - somebody saw you!' : ''));
  }

  /* ---- alarms ---- */

  function runAlarms(dt) {
    var pos = RC.player.state.pos;
    Object.keys(alarms).forEach(function (id) {
      var a = alarms[id], p = a.home.shell.position;
      var away = RC.homes.active === a.home ? 5 : Math.max(5, Math.hypot(p.x - pos.x, p.z - pos.z));
      a.left -= dt;
      if (a.left <= 0) {
        if (a.ringing) {
          if (a.sound) a.sound.stop();
          delete alarms[id];
          return;
        }
        a.ringing = true;
        a.left = RINGS;
        a.sound = sound('houseAlarm', away);
        if (RC.homes.active === a.home) {
          a.reported = true;
          RC.police.report('alarm', { x: p.x, z: p.z });
          RC.hud.flash('The alarm called the police!');
        }
      } else if (a.sound) a.sound.setDistance(away);
      /* heard of while it was already ringing, or before there was sound */
      else if (a.ringing && a.late) a.sound = sound('houseAlarm', away);
    });
  }

  /* one that was tripped `since` s ago, as the dedicated city tells it */
  function remote(id, since) {
    var home = RC.homes.list.filter(function (h) { return h.id === id; })[0];
    if (!home || alarms[id] || !(since < DELAY + RINGS)) return;
    alarms[id] = { home: home, left: since < DELAY ? DELAY - since : DELAY + RINGS - since,
      ringing: since >= DELAY, sound: null, late: since >= DELAY };
  }

  function clear() {
    Object.keys(alarms).forEach(function (id) {
      if (alarms[id].sound) alarms[id].sound.stop();
    });
    alarms = {};
  }

  /* ---- the hint line; on phones the HUD's Take button does the rest ---- */

  function hintText() {
    var home = playing() && RC.homes && RC.homes.active, lines = [];
    if (!home) return '';
    var alarm = alarms[home.id], t = target();
    if (alarm) lines.push(alarm.ringing ? 'Alarm! Get out' : 'Alarm rings in ' + Math.ceil(alarm.left) + ' s');
    if (t) lines.push((RC.player.touch() && !document.body.classList.contains('keys-play') ?
      '' : 'Press E to take: ') + t.valuable.name);
    return lines.join('\n');
  }

  function renderHint() {
    var text = hintText();
    if (!hintEl) {
      if (!text) return;
      hintEl = document.createElement('div');
      hintEl.className = 'shop-msg burglary-msg';
      document.body.appendChild(hintEl);
    }
    if (hintEl.textContent !== text) hintEl.textContent = text;
    hintEl.style.display = text ? '' : 'none';
  }

  function update(dt) {
    var input = RC.core && RC.core.input;
    var down = !!(input && input.keys && input.keys[interactCode()]);
    if (playing() && (pressed || (down && !prevInteract))) take();
    pressed = false;
    prevInteract = down;
    if (dt && RC.player.state.pos) runAlarms(dt);
    renderHint();
  }

  window.addEventListener('keydown', function (e) {
    /* a tap between two frames counts; a key held in a menu does not */
    if (e.repeat || e.code !== interactCode()) return;
    if (playing()) pressed = true;
    else prevInteract = true;
  });

  return { update: update, hint: hint, seen: seen, clear: clear, remote: remote };
})();
