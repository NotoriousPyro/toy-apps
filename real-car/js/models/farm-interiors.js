/* Real Car — js/models/farm-interiors.js: into the barns and silos.
 *
 * The barn's sliding doors and the silo's hatch open and shut with the enter
 * key, for friends too, and the barn's stair leads up to its loft. On the
 * ground the walls are what is built: player.js cuts them from the model and
 * cuts anew when userData.doorStamp changes.
 *
 * RC.farm = { init(), update(), action(pos), move(from, pos), floorAt(x, z),
 *             inside(pos), upstairs, reset() } */
window.RC = window.RC || {};
RC.farm = (function () {
  'use strict';

  var BODY = 0.25;          /* m, half his width */
  var TIME = 1.1;           /* s to slide or swing */
  var farms = null;         /* [{ shell, doors }] */
  var up = null;            /* { farm, where: 'stair' | 'loft', y } */
  var hintEl = null, last = 0;

  function find() {
    if (farms) return farms;
    var scene = RC.core && RC.core.scene, world = scene && scene.getObjectByName('world');
    if (!world) return [];
    var found = world.children.filter(function (o) { return o.name === 'barn' || o.name === 'silo'; });
    if (!found.length) return [];
    return (farms = found.map(function (shell) {
      shell.updateMatrixWorld(true);
      var sides = shell.name === 'barn' ? [-1, 1] : [-1];
      return { shell: shell, id: RC.buildingRegistry.idOf(shell), doors: sides.map(function (z) {
        return { z: z * (shell.name === 'barn' ? 6 : 4.96), open: false, at: 0, leaves: [] };
      }) };
    }).map(function (farm) {
      farm.shell.traverse(function (o) {
        var slide = o.name === 'barn-door', hatch = o.name === 'silo-hatch';
        if (!slide && !hatch) return;
        farm.doors[slide && farm.doors[1] && o.userData.slideSide > 0 ? 1 : 0].leaves.push(o);
      });
      return farm;
    }));
  }

  function local(farm, x, z) { return farm.shell.worldToLocal(new THREE.Vector3(x, 0, z)); }

  function down(farm) {
    return !!(RC.buildingDamage && RC.buildingDamage.fallen(farm.shell));
  }

  function within(farm, p) {
    return farm.shell.name === 'barn' ? Math.abs(p.x) < 9.85 && Math.abs(p.z) < 5.95 :
      Math.hypot(p.x, p.z) < 4.9;
  }

  /* the farm building he stands in, or null */
  function around(x, z) {
    var list = find();
    for (var i = 0; i < list.length; i++) {
      var f = list[i], m = f.shell.position;
      if (Math.abs(m.x - x) < 14 && Math.abs(m.z - z) < 14 && within(f, local(f, x, z))) {
        return down(f) ? null : f;
      }
    }
    return null;
  }

  function pose(door) {
    var t = door.at * door.at * (3 - 2 * door.at);
    door.leaves.forEach(function (leaf) {
      if (leaf.name === 'barn-door') leaf.position.x = leaf.userData.slide * t;
      else leaf.rotation.y = leaf.userData.swing * t;
      leaf.updateMatrixWorld(true);
    });
  }

  function set(i, j, open) {
    var farm = find().filter(function (f) { return f.id === i; })[0], door = farm && farm.doors[j];
    if (!door || door.open === open) return false;
    door.open = open;
    if (RC.audio && RC.audio.click) RC.audio.click();
    return true;
  }

  /* called by js/lan/world.js, before anybody can join */
  function init() {
    var lan = RC.lan;
    lan.define('farmdoor', { relay: true, valid: function (d) {
      return Array.isArray(d) && d.length === 3 && d.every(Number.isInteger) ? d : null;
    } });
    lan.on('farmdoor', function (d) { set(d[0], d[1], !!d[2]); });
    function tell(id) {
      if (lan.role !== 'host') return;
      find().forEach(function (f) {
        f.doors.forEach(function (door, j) { if (door.open) lan.send('farmdoor', [f.id, j, 1], id); });
      });
    }
    lan.on('join', tell);
    lan.on('again', function (d, from) { tell(from); });
    lan.on('end', reset);
  }

  /* whoever stands in a doorway keeps it open */
  function inWay(farm, door, x, z) {
    var p = local(farm, x, z);
    return Math.abs(p.x) < (farm.shell.name === 'barn' ? 2.3 : 0.8) && Math.abs(p.z - door.z) < 0.5;
  }

  function action(pos) {
    if (up) return null;
    var list = find();
    for (var i = 0; i < list.length; i++) {
      var farm = list[i], m = farm.shell.position;
      if (Math.abs(m.x - pos.x) > 14 || Math.abs(m.z - pos.z) > 14 || down(farm)) continue;
      var p = local(farm, pos.x, pos.z), wide = farm.shell.name === 'barn' ? 2.4 : 1;
      for (var j = 0; j < farm.doors.length; j++) {
        var door = farm.doors[j];
        if (Math.abs(p.x) > wide || Math.abs(p.z - door.z) > 1.5) continue;
        return offer(farm, door, j, pos);
      }
    }
    return null;
  }

  function offer(farm, door, j, pos) {
    var text = door.open ? 'Close' : 'Open';
    var what = farm.shell.name === 'barn' ? 'the barn doors' : 'the hatch';
    return { text: text, hint: 'Press F to ' + text.toLowerCase() + ' ' + what, run: function () {
      if (door.open && inWay(farm, door, pos.x, pos.z)) {
        if (RC.hud) RC.hud.flash('Step out of the doorway');
        return;
      }
      set(farm.id, j, !door.open);
      if (RC.lan && RC.lan.role) RC.lan.send('farmdoor', [farm.id, j, door.open ? 1 : 0]);
    } };
  }

  /* ---- the stair and the loft, in the barn's own frame ---- */

  function fittings(farm) {
    var levels = farm.shell.levels;
    return (levels ? levels[0].object : farm.shell).userData.fittings || null;
  }

  function loftFree(data, x, z) {
    var st = data.stair, edge = -2.6, head = st.z1 - 1.3;
    var on = x > edge + 0.3 && x < 9.82 - BODY && Math.abs(z) < 5.82 - BODY ||
      x > st.x0 + BODY && x <= edge + 0.35 && z > head + BODY && z <= st.z1;
    return on && !data.solids.some(function (s) {
      return s.y0 < st.y1 + 1 && s.y1 > st.y1 + 0.2 &&
        x > s.x0 - BODY && x < s.x1 + BODY && z > s.z0 - BODY && z < s.z1 + BODY;
    });
  }

  function onStair(st, x) { return Math.max(st.x0 + BODY, Math.min(st.x1 - BODY, x)); }

  /* a step on the stair or in the loft; true when it is looked after here */
  function move(from, pos) {
    var farm = up ? up.farm : around(from.x, from.z);
    if (!farm || farm.shell.name !== 'barn') return false;
    var data = fittings(farm);
    /* set down somewhere else, or the barn has come down: on the ground */
    if (!data || down(farm) || Math.hypot(pos.x - from.x, pos.z - from.z) > 3 ||
        up && !within(farm, local(farm, from.x, from.z))) {
      up = null;
      return false;
    }
    var st = data.stair, a = local(farm, from.x, from.z), b = local(farm, pos.x, pos.z);
    if (!up) {
      var foot = b.x > st.x0 && b.x < st.x1 && b.z <= st.z0 && b.z > st.z0 - 0.9 &&
        a.z > st.z0 - 0.9 && a.z >= b.z;
      if (!foot) return false;
      up = { farm: farm, where: 'stair' };
    }
    var x = a.x, z = a.z;
    if (up.where === 'stair') {
      x = onStair(st, b.x);
      z = b.z;
      if (z > st.z0) up = null;
      else if (z < st.z1) up.where = 'loft';
    } else if (b.z > st.z1 && a.z <= st.z1 + 0.01 && b.x > st.x0 && b.x < st.x1) {
      up.where = 'stair';
      x = onStair(st, b.x);
      z = b.z;
    } else {
      if (loftFree(data, b.x, z)) x = b.x;
      if (loftFree(data, x, b.z)) z = b.z;
    }
    var p = farm.shell.localToWorld(new THREE.Vector3(x, 0, z));
    pos.x = p.x;
    pos.z = p.z;
    return true;
  }

  /* the floor under him: earth, stair or loft; null away from the farms */
  function floorAt(x, z) {
    var farm = around(x, z);
    if (!farm) return null;
    var base = farm.shell.position.y;
    if (farm.shell.name === 'silo') return base + 0.14;
    var data = fittings(farm);
    if (!data || !up || up.farm !== farm) return base + 0.12;
    var st = data.stair;
    if (up.where === 'loft') return base + st.y1;
    var k = (st.z0 - local(farm, x, z).z) / (st.z0 - st.z1);
    return base + st.y0 + Math.max(0, Math.min(1, k)) * (st.y1 - st.y0);
  }

  function inside(pos) { return !!around(pos.x, pos.z); }

  /* for world/indoor-visibility.js: the barn the camera is in and its gaps.
     A doorway counts unless its doors are shut. */
  function shelter(eye) {
    var farm = around(eye.x, eye.z);
    if (!farm || farm.shell.name !== 'barn' || eye.y - farm.shell.position.y > 5.8) return null;
    var levels = farm.shell.levels;
    var gaps = (levels ? levels[0].object : farm.shell).userData.openings;
    if (!gaps) return null;
    var openings = [];
    gaps.forEach(function (gap) {
      var door = gap.door && farm.doors[gap.door < 0 ? 0 : 1];
      if (door && !door.at) return;
      var b = gap.box;
      openings.push(new THREE.Box3(new THREE.Vector3(Math.min(b[0], b[1]), b[2], Math.min(b[4], b[5])),
        new THREE.Vector3(Math.max(b[0], b[1]), b[3], Math.max(b[4], b[5])))
        .expandByScalar(0.1).applyMatrix4(farm.shell.matrixWorld));
    });
    return { building: farm.shell, keep: [], openings: openings };
  }

  function hint(text) {
    if (!hintEl) {
      if (!text || typeof document === 'undefined') return;
      hintEl = document.createElement('div');
      hintEl.className = 'shop-msg';
      hintEl.style.top = '80%';
      document.body.appendChild(hintEl);
    }
    hintEl.style.display = text ? '' : 'none';
    if (text && hintEl.textContent !== text) hintEl.textContent = text;
  }

  function update() {
    var now = performance.now(), dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    find().forEach(function (farm) {
      farm.doors.forEach(function (door) {
        var to = door.open ? 1 : 0;
        if (door.at === to) return;
        door.at = door.open ? Math.min(1, door.at + dt / TIME) : Math.max(0, door.at - dt / TIME);
        pose(door);
        if (door.at === to) farm.shell.userData.doorStamp = (farm.shell.userData.doorStamp || 0) + 1;
      });
    });
    var ps = RC.player && RC.player.state;
    var playing = !RC.app || RC.app.getState() === 'play';
    var on = playing && ps && ps.pos && ps.mode === 'foot' && !RC.player.down && !RC.player.touch();
    var a = on ? action(ps.pos) : null;
    hint(a && a.hint);
  }

  function reset() {
    up = null;
    (farms || []).forEach(function (farm) {
      farm.doors.forEach(function (door) {
        if (!door.open && !door.at) return;
        door.open = false;
        door.at = 0;
        pose(door);
        farm.shell.userData.doorStamp = (farm.shell.userData.doorStamp || 0) + 1;
      });
    });
    hint(null);
  }

  return { init: init, update: update, action: action, move: move, floorAt: floorAt, inside: inside, reset: reset, shelter: shelter,
    /* on the stair or in the loft: the camera goes up with him */
    get upstairs() { return !!up; } };
})();
