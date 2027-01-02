/* Real Car — ammunition somebody stowed away: in back gardens, behind the
 * shops and the barns. Each game picks other places; the players of a LAN
 * game see the same ones, and the host says who gets which.
 *
 * RC.ammoCaches = { init(), update(dt, scene), layout(seed), KINDS, SPOTS,
 *                   list() -> [{ id, kind, x, z, taken }] } */
window.RC = window.RC || {};
RC.ammoCaches = (function () {
  'use strict';

  /* count: rounds in one cache */
  var KINDS = {
    pistol: { name: 'Pistol rounds', count: 18 },
    shotgun: { name: 'Shotgun shells', count: 8 },
    smg: { name: 'SMG rounds', count: 45 },
    rifle: { name: 'Rifle rounds', count: 6 },
    grenade: { name: 'Grenades', count: 2 },
    tnt: { name: 'TNT', count: 1 },
    launcher: { name: 'Rockets', count: 1 }
  };
  /* what one game has lying about: the heavy ones are rare */
  var LOAD = ['pistol', 'pistol', 'pistol', 'pistol', 'pistol', 'shotgun', 'shotgun', 'shotgun',
    'smg', 'smg', 'rifle', 'rifle', 'grenade', 'tnt', 'launcher'];
  /* behind and beside buildings. Each was walked to from the road with the
     game's own walls and solids, at least 11 m from a road's middle. */
  var SPOTS = [
    [-279.1, -381], [-385.1, -126], [-156.1, -457], [-521.9, -462], [68.1, -458], [-273, -12.9],
    [-43.4, 425], [-249, -80.1], [-175.5, -132.1], [-322, -154.1], [-470.5, -479.6],
    [-333.5, -468.4], [-268.5, -481.6], [-231.5, -470.4], [-368.5, -422.4], [-270.5, -421.4],
    [-468.5, -380.6], [-429.5, -368.4], [-332, -379.1], [-333.5, -319.4], [-130.5, -380.6],
    [-170.5, -322.4], [-465.5, -281.6], [-432.4, -268.1], [-467.5, -222.7], [-368.5, -279.6],
    [-270.5, -270.4], [-134.5, -278.6], [-168.5, -221.4], [-366.5, -180.6], [-267.5, -169.4],
    [-131.5, -179.6], [143, -439.1], [240.9, 67], [-159.1, 267], [240.9, 443]
  ];
  var APART = 45;              /* m between two caches */
  var REACH = 1.2;             /* m to take one */

  function random(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* the same seed, the same places; id is the spot's number */
  function layout(seed) {
    var next = random(seed), order = SPOTS.map(function (s, i) { return i; }), out = [];
    for (var i = order.length - 1; i > 0; i--) {
      var j = Math.floor(next() * (i + 1)), t = order[i];
      order[i] = order[j];
      order[j] = t;
    }
    order.forEach(function (id) {
      var x = SPOTS[id][0], z = SPOTS[id][1];
      if (out.length >= LOAD.length || out.some(function (c) {
        return Math.hypot(c.x - x, c.z - z) < APART;
      })) return;
      out.push({ id: id, kind: LOAD[out.length], x: x, z: z });
    });
    return out;
  }

  var caches = [], laid = null;      /* the seed they were laid out for */
  var shared = [];                   /* a LAN game: ids taken in it */
  var asked = 0, fullOf = null;

  /* The places are saved with the game. What was emptied lasts only as long
     as the rounds out of it do: a game opened again finds both as they were. */
  var emptied = [], emptiedOf = null;
  function solo() {
    var data = RC.save.load();
    if (!data.ammoCaches) {
      data.ammoCaches = { seed: 1 + Math.floor(Math.random() * 4294967294) };
      RC.save.save();
    }
    if (emptiedOf !== data.ammoCaches) {
      emptiedOf = data.ammoCaches;
      emptied = [];
    }
    return { seed: data.ammoCaches.seed, taken: emptied };
  }

  function taken(id) {
    return (RC.lan && RC.lan.id ? shared : solo().taken).indexOf(id) >= 0;
  }

  /* ---- what is seen ---- */

  function label(text, width, back, ink) {
    var canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = 64;
    var g = canvas.getContext('2d');
    g.fillStyle = back;
    g.fillRect(0, 0, width, 64);
    g.fillStyle = ink;
    g.font = 'bold 30px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, width / 2, 34, width - 16);
    var map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    return map;
  }

  /* a steel ammunition can with its stencil, and a tag read from close by */
  function build(c) {
    var kind = KINDS[c.kind], group = new THREE.Group();
    var steel = new THREE.MeshStandardMaterial({ color: 0x647040, roughness: 0.6, metalness: 0.45 });
    var dark = new THREE.MeshStandardMaterial({ color: 0x23271a, roughness: 0.5, metalness: 0.6 });
    function box(w, h, d, x, y, z, m) {
      var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
    box(0.46, 0.24, 0.2, 0, 0.12, 0, steel);
    box(0.48, 0.05, 0.22, 0, 0.265, 0, steel);
    box(0.2, 0.02, 0.03, 0, 0.33, 0, dark);
    box(0.02, 0.04, 0.03, -0.09, 0.305, 0, dark);
    box(0.02, 0.04, 0.03, 0.09, 0.305, 0, dark);
    box(0.03, 0.09, 0.08, 0.245, 0.23, 0, dark);
    var text = kind.name.toUpperCase() + '  ×' + kind.count;
    var stencil = new THREE.MeshStandardMaterial({ roughness: 0.7,
      map: label(text, 384, '#647040', '#f2e59a') });
    [1, -1].forEach(function (side) {
      var face = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.07), stencil);
      face.position.set(0, 0.13, side * 0.102);
      face.rotation.y = side > 0 ? 0 : Math.PI;
      group.add(face);
    });
    var tag = new THREE.Sprite(new THREE.SpriteMaterial({
      map: label(text, 384, 'rgba(14,16,12,0.82)', '#f4f1e4'), transparent: true, depthWrite: false }));
    tag.position.y = 0.62;
    tag.scale.set(1.5, 0.25, 1);
    tag.visible = false;
    group.add(tag);
    group.traverse(function (o) { o.userData.weaponEffect = true; });   /* no bullet stops at it */
    group.name = 'ammo-cache';
    group.scale.setScalar(1.25);
    tag.scale.multiplyScalar(0.8);
    tag.position.multiplyScalar(0.8);
    group.position.set(c.x, RC.car.groundHeight(c.x, c.z), c.z);
    group.rotation.y = (c.id * 2.4) % (2 * Math.PI);
    c.mesh = group;
    c.tag = tag;
  }

  function drop(c) {
    if (c.mesh.parent) c.mesh.parent.remove(c.mesh);
    c.mesh.traverse(function (o) {
      if (o.geometry && !o.isSprite) o.geometry.dispose();
      if (o.material) {
        if (o.material.map) o.material.map.dispose();
        o.material.dispose();
      }
    });
  }

  function lay(seed) {
    caches.forEach(drop);
    caches = layout(seed);
    caches.forEach(build);
    laid = seed;
    fullOf = null;
  }

  /* ---- taking one ---- */

  /* in the middle of a sentence; SMG and TNT keep their capitals */
  function plain(name) {
    return /^[A-Z][a-z]/.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name;
  }

  function note(text) { if (RC.hud) RC.hud.flash(text); }

  function give(c) {
    var got = RC.weapons.addAmmo(c.kind, KINDS[c.kind].count);
    if (RC.audio && RC.audio.click) RC.audio.click();
    note('Found ' + plain(KINDS[c.kind].name) + ': +' + got);
  }

  /* the host's word, or a game of one's own: `who` has this one */
  function settle(id, who) {
    if (taken(id)) return;
    var c = caches.filter(function (o) { return o.id === id; })[0];
    if (RC.lan && RC.lan.id) shared.push(id);
    else solo().taken.push(id);
    if (c && who === (RC.lan && RC.lan.id || 0)) give(c);
  }

  function claim(id, who) {
    if (taken(id)) return;
    settle(id, who);
    if (RC.lan && RC.lan.id) RC.lan.send('cachegone', [id, who]);
  }

  function take(c) {
    if (!(RC.weapons.ammoRoom(c.kind) > 0)) {
      if (fullOf !== c) note('No room for more ' + plain(KINDS[c.kind].name));
      fullOf = c;
    } else if (!RC.lan || !RC.lan.id) claim(c.id, 0);
    else if (RC.lan.role === 'host') claim(c.id, RC.lan.id);
    else if (performance.now() - asked > 1000) {
      asked = performance.now();
      RC.lan.send('cachetake', c.id);
    }
  }

  function update(dt, scene) {
    if (!scene || !RC.weapons.addAmmo) return;
    var seed = RC.lan && RC.lan.id ? RC.lan.seed : solo().seed;
    if (seed !== laid) lay(seed);
    var ps = RC.player.state, foot = ps.mode === 'foot' && !RC.player.down && !RC.homes.active;
    var gone = RC.lan && RC.lan.id ? shared : solo().taken;
    caches.forEach(function (c) {
      var p = c.mesh.position;
      var far = ps.pos ? Math.hypot(ps.pos.x - p.x, ps.pos.z - p.z) : Infinity;
      /* small: not worth drawing from further off */
      c.mesh.visible = gone.indexOf(c.id) < 0 && far < 70;
      if (c.mesh.visible && !c.mesh.parent) scene.add(c.mesh);
      c.tag.visible = far < 4;
      if (c.mesh.visible && foot && far <= REACH && Math.abs(ps.pos.y - p.y) < 1.5) take(c);
      else if (fullOf === c && far > REACH + 1) fullOf = null;
    });
  }

  function whole(n, max) { return Number.isInteger(n) && n >= 0 && n <= max; }

  function init() {
    var lan = RC.lan, last = SPOTS.length - 1;
    lan.define('cachetake', { valid: function (id) { return whole(id, last) ? id : null; } });
    lan.define('cachegone', { valid: function (d) {
      return Array.isArray(d) && d.length === 2 && whole(d[0], last) && whole(d[1], Math.max(4, (lan.capacity || 0) + 1)) ? d : null;
    } });
    lan.on('cachetake', function (id, from) {
      if (lan.role !== 'host') return;
      var c = caches.filter(function (o) { return o.id === id; })[0], w = RC.lanMotion.player(from);
      if (c && w && Math.hypot(w.x - c.x, w.z - c.z) <= REACH + 3) claim(id, from);
    });
    lan.on('cachegone', function (d) { if (lan.role !== 'host') settle(d[0], d[1]); });
    /* a friend who comes later hears what is gone already */
    lan.on('join', function (id) {
      if (lan.role !== 'host') return;
      shared.forEach(function (c) { lan.send('cachegone', [c, 0], id); });
    });
    lan.on('welcome', function () { shared = []; });
    lan.on('end', function () { shared = []; });
  }

  /* a can of one kind by itself, for js/host-spawn.js */
  function model(kind) {
    var c = { id: 0, kind: kind, x: 0, z: 0 };
    build(c);
    c.tag.visible = true;
    return c.mesh;
  }

  return {
    init: init, update: update, layout: layout, model: model, KINDS: KINDS, SPOTS: SPOTS,
    list: function () {
      return caches.map(function (c) {
        return { id: c.id, kind: c.kind, x: c.x, z: c.z, taken: taken(c.id) };
      });
    }
  };
})();
