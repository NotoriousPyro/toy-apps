/* Real Car — js/flight.js: flying the aeroplane and the helicopter at the
 * airport, and the two that pass over the town.
 *
 * RC.flight = { active(), update(dt), ambient(dt), quiet(), reset(),
 *               board(kind), destroy(craft), recover(), craft,
 *               flashable(), flash(craft),
 *               hurt(craft, rotorDamage, dt) }
 * A destroyed craft is announced once as window 'rc:vehicle-destroyed'
 * {mesh, position, cause: 'rotor' | 'crash'}.
 *
 * On foot, walk to the marked door and press F, the key that
 * enters a car (or tap the button; js/player.js hears the key). Aboard,
 * one set of controls serves both: W/S power or forward and back, A/D turn,
 * Space up, Shift down, Z view, F step out once it stands still.
 * The plane needs a take-off run and speed to stay up; the helicopter lifts
 * straight and hovers when left alone. A hard or crooked landing, or a
 * building or tree in the way, wrecks it; the wreck lies
 * there until vehicle-respawn.js puts a whole one on its stand.
 * While aboard, player.state stays 'foot' with pos following the aircraft,
 * so the map follows; app.js leaves walking, weapons and police alone. */
window.RC = window.RC || {};
RC.flight = (function () {
  'use strict';

  var G = 9.81;
  /* The flight area, in m from the middle of the map either way. The hills
     stand at 585 and the ground ends at 1200: past AREA the pilot has GRACE
     seconds to turn back, then (or past FAR at once) is turned back until
     inside HOME. Nothing out there hurts. A jet is warned by where it will
     be, and has less time. */
  var AREA = 700, HOME = 640, FAR = 950, GRACE = 10;
  /* how far the chase view may rise to see over a building, m */
  var RISE = 20;
  var TAIL = 6;                       /* how far a helicopter reaches back */
  var SWINGS = [0.45, -0.45];         /* the side steps the view tries */
  var roofs = new WeakMap();
  var list = [], flying = null, ready = false, sky = [], skyTime = 0;
  var ui = null, wrecked = null, view = 'chase', camAt = null, lastPrompt = null;

  function wing(c) { return RC.flightDynamics.wing(c); }
  var HELI_MASS = 2000;        /* kg, what a body strike carries into a wall */
  function v3(x, y, z) { return new THREE.Vector3(x || 0, y || 0, z || 0); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function toward(v, want, step) { return v < want ? Math.min(want, v + step) : Math.max(want, v - step); }
  function ground(p) { return RC.car.groundHeight(p.x, p.z); }

  /* ---- the aircraft ---- */

  function add(kind, mesh) {
    var d = mesh.userData;
    mesh.rotation.reorder('YXZ');        /* so that y is the heading */
    var craft = { kind: kind, mesh: mesh, home: mesh.position.clone(), homeYaw: mesh.rotation.y,
      door: v3().copy(kind === 'plane' ? d.mount : d.mount.door),
      /* what touches things: nose, tail or wing tips */
      points: d.jet ? [v3(0, 1.7, -6.8), v3(0, 1.75, 5.7), v3(-4.6, 1.7, 1.9), v3(4.6, 1.7, 1.9),
        v3(-1.35, 3.9, 4.5), v3(1.35, 3.9, 4.5)] : kind === 'plane' ? [v3(0, 1, -3.2), v3(0, 1.5, 3.8), v3(-5.4, 2.2, 0), v3(5.4, 2.2, 0)] :
        [v3(0, 1, -2.4), v3(0, 1.5, 5.8)],
      rotorTips: kind === 'heli' ? [v3(-5, 2.9, 0), v3(5, 2.9, 0)] : [] };
    park(craft);
    list.push(craft);
    if (ui) ringFor(craft);       /* the UI already stands: give it its ring */
    return craft;
  }

  function park(c) {
    if (c.mesh.userData.resetRotors) c.mesh.userData.resetRotors();
    c.taken = false;
    c.mesh.position.copy(c.home);
    c.mesh.rotation.set(0, c.homeYaw, 0);
    c.mesh.visible = true;
    c.yaw = c.homeYaw;
    c.speed = c.climb = c.power = c.pitch = c.roll = c.spin = c.keyTurn = 0;
    c.air = null;
    c.grounded = true;
    c.seen = null;
    c.contact = c.scrape = c.struck = null;
    c.lean = c.nod = c.yawRate = c.driftX = c.driftZ = 0;
    c.keyYaw = c.slideX = c.slideZ = 0;
    animate(c, 0);
  }

  /* Once the world stands, and before car.js takes note of what is solid. */
  function setUp() {
    var scene = RC.core && RC.core.scene;
    var world = scene && scene.getObjectByName('world');
    if (ready || !world) return;
    ready = true;
    var plane = RC.models.aeroplane && RC.models.aeroplane.plane;
    if (plane) {
      scene.attach(plane);
      add('plane', plane);
    }
    /* The apron craft keep their own livery and registered walking hull.
       Police patrol helicopters are created separately from these. */
    RC.aircraftHulls.meshes.forEach(function (mesh) {
      if (mesh.parent !== world || mesh.name !== 'helicopter') return;
      scene.attach(mesh);
      mesh.visible = true;
      add('heli', mesh);
    });
    /* last, so the others keep their numbers in a LAN game */
    var jet = RC.models.fighterJet && RC.models.fighterJet.jet;
    if (jet) {
      scene.attach(jet);
      add('plane', jet);
    }
    if (RC.models.aeroplane) sky.push({ mesh: RC.models.aeroplane.create(), x: -250, z: -200, r: 170, y: 75, v: 34 });
    if (RC.models.helicopter) sky.push({ mesh: RC.models.helicopter.create({}), x: -300, z: -300, r: 90, y: 45, v: 18 });
    sky.forEach(function (s) {
      s.mesh.rotation.order = 'YXZ';
      scene.add(s.mesh);
    });
  }

  function animate(c, dt) {
    var update = c.mesh.userData.update;
    if (!update) return;
    if (c.kind === 'plane') {
      update(dt, { power: c.power, speed: c.speed, grounded: c.grounded, pitch: c.pitch,
        roll: c.roll, yaw: c.yaw, altitude: c.mesh.position.y,
        on: !!(c.mesh.userData.playerPilot || c.remote),
        far: c.mesh.position.distanceTo(RC.camera.camera.position) });
    } else {
      /* one a friend flies strikes on his machine, not on this one */
      c.spin = update(dt, { power: c.power, ground: ground(c.mesh.position), stopped: !c.power,
        remote: !!c.remote,
        listener: RC.camera.camera.position }) || 0;
    }
  }

  /* The ones overhead go their rounds. */
  function ambient(dt) {
    setUp();
    skyTime += dt;
    sky.forEach(function (s, i) {
      if (s.burnt) return;
      var a = skyTime * s.v / s.r + i * 2;
      s.mesh.position.set(s.x + Math.cos(a) * s.r, s.y, s.z + Math.sin(a) * s.r);
      s.mesh.rotation.set(0, Math.PI - a, i ? 0 : 0.3);
      if (s.mesh.userData.update) {
        s.mesh.userData.update(dt, { power: i ? 0.8 : 0.02, speed: s.v, grounded: false, pitch: 0,
          roll: 0.3, yaw: Math.PI - a, altitude: s.y, silent: true });
      }
    });
    if (!flying) walkUp();
  }

  /* ---- keys and touch ---- */

  /* What the pilot holds. Throttle and yaw have bindings of their own;
     keys and buttons are all or nothing, the stick is as far as it is pushed. */
  function held() {
    var k = RC.core.input.keys, map = RC.data.inputMap.keys, t = RC.core.input.touch;
    function any(codes) { return (codes || []).some(function (c) { return k[c]; }); }
    return {
      more: any(map.throttleUp) || !!touch.more, less: any(map.throttleDown) || !!touch.less,
      keys: (any(map.steerRight) || touch.right ? 1 : 0) - (any(map.steerLeft) || touch.left ? 1 : 0),
      stick: t && t.stick ? t.stick.x : 0,
      yaw: (any(map.yawRight) || touch.yawR ? 1 : 0) - (any(map.yawLeft) || touch.yawL ? 1 : 0),
      up: !!(k.Space || touch.up), down: !!(k.ShiftLeft || k.ShiftRight || touch.down)
    };
  }

  var touch = {};

  function still() {
    var keys = RC.core.input.keys;
    Object.keys(keys).forEach(function (c) { keys[c] = false; });
    letGoTouch();
  }

  /* Fingers only: a held key is still held after boarding, and says so itself
     when it is let go (js/core.js). */
  function letGoTouch() {
    var input = RC.core.input;
    ['left', 'right', 'gas', 'brake'].forEach(function (n) { input.touch[n] = false; });
    input.touch.stick = null;
    touch = {};
  }

  /* ---- boarding ---- */

  function doorAt(c) {
    c.mesh.updateMatrixWorld();
    return c.mesh.localToWorld(c.door.clone());
  }

  function near() {
    var ps = RC.player && RC.player.state;
    if (!ps || ps.mode !== 'foot' || !ps.pos) return null;
    var closest = null, reach = 2.8;
    list.forEach(function (c) {
      if (c.burnt || !c.grounded || c.mesh.userData.aiPilot) return;
      if (c.remote && !RC.lanAircraft.rideable(c)) return;
      var door = doorAt(c);
      var distance = Math.hypot(door.x - ps.pos.x, door.z - ps.pos.z);
      if (distance < reach && Math.abs(door.y - ground(ps.pos)) < 1.5) {
        closest = c;
        reach = distance;
      }
    });
    return closest;
  }

  function name(c) {
    if (c.mesh.userData.jet) return 'fighter jet';
    if (c.kind === 'plane') return 'aeroplane';
    return c.mesh.userData.police ? 'police helicopter' : 'helicopter';
  }

  /* what the enter key is called on screen */
  function keyName() {
    return RC.data.inputMap.keys.enterExit[0].replace('Key', '');
  }

  /* the aircraft whose door he stands at, and how far off it is */
  function reach() {
    var c = near();
    if (!c) return null;
    var door = doorAt(c), pos = RC.player.state.pos;
    return { craft: c, distance: Math.hypot(door.x - pos.x, door.z - pos.z) };
  }

  /* the ring at the door, and the offer to get in */
  function walkUp() {
    if (!list.length) return;
    build();
    var ps = RC.player && RC.player.state, playing = RC.app.getState() === 'play';
    list.forEach(function (c) {
      if (!c.ring) return;               /* a spare added after build() gets one in add() */
      var door = doorAt(c);
      c.ring.position.set(door.x, ground(door) + 0.06, door.z);
      c.ring.visible = playing && !!ps && ps.mode === 'foot' && !!ps.pos &&
        Math.hypot(door.x - ps.pos.x, door.z - ps.pos.z) < 60;
    });
    /* only what the key would board: a nearer car or a door wins */
    var offer = playing && RC.player.offered();
    var c = offer && offer.craft;
    var prompt = c ? (c.remote ? 'Ride in the ' : 'Board the ') + name(c) + (byTouch() ? '' : ' \u00b7 ' + keyName()) : '';
    if (prompt !== lastPrompt) {
      lastPrompt = prompt;
      ui.board.textContent = prompt;
      ui.board.hidden = !prompt;
    }
  }

  function board(kind) {
    var c = kind ? list.find(function (x) {
      if (kind === 'jet' || x.mesh.userData.jet) return kind === 'jet' && !!x.mesh.userData.jet;
      return kind === 'police' ? x.mesh.userData.police : x.kind === kind && !x.mesh.userData.police;
    }) : near();
    if (!c || !c.grounded || c.mesh.userData.aiPilot || flying || c.burnt ||
        RC.player.state.mode !== 'foot' || RC.app.getState() !== 'play') return false;
    if (c.remote) return RC.lanAircraft.ride(c);
    build();
    letGoTouch();
    RC.audio.engine(0);
    flying = c;
    c.mesh.userData.playerPilot = true;
    if (c.mesh.userData.police && !c.taken) {
      c.taken = true;
      var at = doorAt(c);
      RC.police.report('carTheft', { parkedCar: true, x: at.x, y: at.y + 1.2, z: at.z }, c.mesh);
    }
    camAt = null;
    view = 'chase';
    RC.player.hideBody(true);
    list.forEach(function (x) { if (x.ring) x.ring.visible = false; });
    ui.board.hidden = true;
    lastPrompt = null;
    ui.panel.hidden = false;
    document.body.classList.add('flying');
    return true;
  }

  function release(c) {
    c.mesh.userData.playerPilot = false;
    flying = camAt = null;
    c.away = 0;
    c.guided = false;
    c.power = c.speed = c.climb = c.keyTurn = 0;
    c.air = null;
    c.contact = c.scrape = null;
    c.flaps = c.buffet = c.stallTime = 0;
    c.warned = c.stalled = false;
    animate(c, 0);
    if (c.mesh.userData.cabinView) c.mesh.userData.cabinView(false);
    ui.panel.hidden = true;
    document.body.classList.remove('flying');
    if (RC.camera.leaveAircraft) RC.camera.leaveAircraft();
    if (RC.flightGuide) RC.flightGuide.quiet();
    still();
  }

  function leave(c) {
    var ps = RC.player.state, door = doorAt(c);
    release(c);
    ps.pos.set(door.x, 0, door.z);
    ps.heading = c.yaw;
    ps.speed = 0;
    RC.player.hideBody(false);
    /* behind him along the flank: the view from before boarding can look
       through the aircraft, which leaves the camera over his head */
    if (RC.camera.snap) RC.camera.snap({ pos: ps.pos, heading: ps.heading, speed: 0 });
  }

  function stepOut() {
    var c = flying;
    if (!c || !c.grounded || Math.abs(c.speed) > 1) return false;
    /* a broken rotor stays broken, where he left it */
    leave(c);
    return true;
  }

  /* ---- a broken rotor ---- */

  /* The blow itself, once for each: away from what was struck, the speed
     into it gone, the airframe wrenched round and left heavy on that side. */
  function jolt(c, d) {
    var hit = d.last;
    c.seen = hit;
    var n = hit.normal, hard = Math.sqrt(hit.energy);
    var kick = Math.min(7, hard / 60);
    var into = (Math.sin(c.yaw) * n.x + Math.cos(c.yaw) * n.z) * c.speed;
    if (into > 0) c.speed -= c.speed * Math.min(1, into / Math.abs(c.speed)) * Math.min(1, hard / 300);
    c.driftX += n.x * kick;
    c.driftZ += n.z * kick;
    c.climb += n.y * kick;
    var dx = hit.point.x - c.mesh.position.x, dz = hit.point.z - c.mesh.position.z;
    var side = dx * Math.cos(c.yaw) - dz * Math.sin(c.yaw);
    var back = dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw);
    var reach = Math.hypot(side, back) || 1;
    c.lean = -side / reach * d.imbalance * 0.25;
    c.nod = back / reach * d.imbalance * 0.18;
    c.yawRate += clamp((dz * n.x - dx * n.z) / reach, -1, 1) * Math.min(1.5, hard / 250);
  }

  /* Spin, sideways slide and, with too little rotor left, the fall. */
  function hurt(c, d, dt) {
    if (d.last && d.last !== c.seen) jolt(c, d);
    if (c.grounded) {
      c.yawRate = c.driftX = c.driftZ = 0;
      return;
    }
    /* without the tail rotor nothing holds the body against the engine */
    c.yawRate = toward(c.yawRate, (1 - d.yaw) * c.spin * 2.5, 1.2 * dt);
    c.yaw += c.yawRate * dt;
    /* the lift leans with the airframe and drags it that way; the air takes
       the speed off again, but not off skids that stand on a car */
    var air = c.seated ? 1 : Math.exp(-0.35 * dt);
    c.driftX = (c.driftX - G * c.lean * Math.cos(c.yaw) * dt) * air;
    c.driftZ = (c.driftZ + G * c.lean * Math.sin(c.yaw) * dt) * air;
  }

  /* ---- the edge of the map ---- */

  /* What the pilot holds, as keys, and what the aircraft is given: the same,
     unless it is being turned back. */
  function edge(c, k, dt) {
    var p = c.mesh.position, w = c.kind === 'plane' ? wing(c) : null;
    var lead = w && !c.guided ? w.ahead * c.speed : 0;
    var out = Math.max(Math.abs(p.x - (lead ? Math.sin(c.yaw) * lead : 0)),
      Math.abs(p.z - (lead ? Math.cos(c.yaw) * lead : 0)));
    /* on the ground he is left alone: flown from there a helicopter would
       never move, and a parked aeroplane would drive off */
    if (c.grounded || out <= (c.guided ? HOME : AREA)) {
      c.away = 0;
      c.guided = false;
      return k;
    }
    c.away = (c.away || 0) + dt;
    if (c.away >= (w ? w.grace : GRACE) || Math.max(Math.abs(p.x), Math.abs(p.z)) > FAR) c.guided = true;
    if (!c.guided) return k;
    var home = Math.atan2(p.x, p.z) - c.yaw;     /* the nose to the middle */
    home = Math.atan2(Math.sin(home), Math.cos(home));
    var low = !c.grounded && p.y - ground(p) < 35;
    /* an aeroplane slows for a tighter turn, but never towards a stall */
    var plane = c.kind === 'plane';
    return {
      keys: 0, stick: clamp(-home * 2, -1, 1), yaw: 0,
      turn: clamp(-home * 2, -1, 1),
      more: plane ? c.speed < w.easy - 2 : Math.abs(home) < 1.2,
      less: plane ? c.speed > w.easy + 2 : false,
      up: low || k.up, down: !low && k.down
    };
  }

  function warning(c) {
    if (!c.away) return '';
    return c.guided ? 'Flying you back to town' :
      'Leaving the flight area \u00b7 turn back: ' +
      Math.ceil((c.kind === 'plane' ? wing(c).grace : GRACE) - c.away) + ' s';
  }

  /* ---- flight ---- */

  /* The controls act (js/flight-dynamics.js, js/helicopter-controls.js), then
     it moves and meets what is there. */
  function fly(c, dt) {
    var p = c.mesh.position, k = edge(c, held(), dt), floor = ground(p);
    c.struck = c.scrape = null;
    var vy = c.kind === 'plane' ? RC.flightDynamics.fly(c, k, dt, floor) :
      RC.helicopterControls.fly(c, k, dt, hurt);
    p.x += (c.kind === 'plane' ? c.air.x : -Math.sin(c.yaw) * c.speed) * dt;
    p.z += (c.kind === 'plane' ? c.air.z : -Math.cos(c.yaw) * c.speed) * dt;
    p.y += vy * dt;
    p.x += c.driftX * dt;
    p.z += c.driftZ * dt;
    p.x += (c.slideX || 0) * dt;
    p.z += (c.slideZ || 0) * dt;
    /* on, or against, a car (js/aircraft-contact.js) */
    var on = RC.aircraftContact && RC.aircraftContact.press(c, k, dt);
    if (on && on.crash && crash(c, 'car')) return;
    floor = ground(p);
    if (c.grounded) p.y = floor;
    else if (p.y <= floor && vy >= 0) p.y = floor;       /* just lifting off */
    else if (p.y <= floor) {
      /* touching down */
      var hard = vy < (c.kind === 'plane' ? wing(c).hard : -4.5) || Math.abs(c.roll) > 0.35 || c.pitch < -0.18 ||
        (c.kind === 'heli' && Math.abs(c.speed) > 10);
      p.y = floor;
      if (hard && crash(c, 'ground')) return;
      c.grounded = true;
      c.yawRate = c.driftX = c.driftZ = 0;
      c.pitch = c.roll = c.climb = 0;
    }
    var shake = shaking(c);
    lie(c, shake);
    if (scrapes(c)) crash(c, 'scrape');
    else if (strikes(c)) crash(c, 'solid');
    else c.contact = null;
  }

  /* turned as it now flies: in the air a wing rolls about its body, not its wheels */
  function lie(c, shake) {
    var about = c.kind === 'plane' && !c.grounded && middle(c);
    c.mesh.rotation.set(c.pitch + shake * 0.5, c.yaw, c.roll + shake);
    if (about) c.mesh.position.add(about.sub(middle(c)));
  }

  /* from where its wheels are to the middle of its body, as it now lies */
  function middle(c) { return v3(0, 1.4, 0).applyQuaternion(c.mesh.quaternion); }

  /* Banked low or on its back, a wing tip, the fin or the canopy meets the
     ground before the wheels do. */
  function scrapes(c) {
    if (c.kind !== 'plane' || c.grounded || Math.cos(c.roll) > 0.8) return false;
    c.mesh.updateMatrixWorld();
    var hit = null;
    c.points.concat(v3(0, 2.6, 0)).forEach(function (point) {
      var at = c.mesh.localToWorld(point.clone()), depth = ground(at) - at.y;
      if (depth > 0 && (!hit || depth > hit.depth)) hit = { depth: depth };
    });
    c.scrape = hit;
    return !!hit;
  }

  /* unequal blades beat the whole airframe */
  function shaking(c) {
    var d = c.mesh.userData.rotorDamage;
    if (d) return d.imbalance * 0.035 * c.spin * Math.sin(skyTime * 39);
    return (c.buffet || 0) * 0.018 * Math.sin(skyTime * 47);    /* near the stall */
  }

  /* Is this point inside the solid? An aircraft's hull has had its own
     height check. */
  function within(s, at, roof) {
    var size = s.obj && s.obj.userData && s.obj.userData.size;
    var top = roof || (size && size.height ? size.height : s.obj ? 4 : 0);
    if (!s.aircraft && at.y - ground(at) > top) return false;
    var dx = at.x - s.x, dz = at.z - s.z;
    return Math.abs(dx * s.cos - dz * s.sin) < s.hx && Math.abs(dx * s.sin + dz * s.cos) < s.hz;
  }

  /* A helicopter meets such a building where its structure still stands,
     not anywhere above its ground plan. */
  function structural(c, s) { return c.kind === 'heli' && RC.rotorStrike.handles(s.obj); }

  /* A wing, nose or tail inside something that stands. */
  function strikes(c) {
    var p = c.mesh.position;
    if (!RC.car.solidsNear || (c.grounded && Math.abs(c.speed) < 1)) return false;
    var solids = RC.car.solidsNear(p.x, p.z, 10);
    c.mesh.updateMatrixWorld();
    c.struck = null;
    if (solids.some(meets)) return true;
    function meets(s) {
      if (!structural(c, s)) return false;
      var hit = RC.flightStructure.contact(c.mesh, RC.buildingDamage.bodyOf(s.obj));
      if (hit) c.struck = { solid: s, at: hit.point, normal: hit.normal, depth: hit.depth,
        climb: c.climb };            /* a crash stops the craft before it dents */
      return !!hit;
    }
    function hits(local, tip) {
      var at = c.mesh.localToWorld(local.clone());
      return solids.some(function (s) {
        if (s.aircraft && (s.aircraft === c.mesh || at.y < s.minY || at.y > s.maxY)) return false;
        if (tip && RC.rotorStrike.handles(s.obj)) return false;
        if (!tip && structural(c, s)) return false;
        /* cars give way (js/aircraft-contact.js); the blades still strike them */
        if (!tip && c.kind === 'heli' && s.obj && s.obj.userData && s.obj.userData.wheels) return false;
        var inside = within(s, at);
        if (inside) c.struck = { solid: s, at: at, tip: Math.abs(local.x) > 2 };
        return inside;
      });
    }
    if (c.points.some(function (point) { return hits(point, false); })) return true;
    var damage = c.mesh.userData.rotorDamage;
    /* a falling helicopter comes down on a roof belly first */
    if (damage && damage.failed && hits(v3(0, 0.3, 0), false)) return true;
    return (!damage || damage.lift === 1) &&
      c.rotorTips.some(function (point) { return hits(point, true); });
  }

  /* Where a plane flies into a building it breaks it there; that building
     is then not hurt again by its wreck bursting. Returns it, or null. */
  function gash(c, speed) {
    var hit = c.struck;
    c.struck = null;
    if (hit && hit.normal) dent(c, hit, speed);
    if (c.kind !== 'plane' || !hit || !hit.solid.obj || !RC.buildingDamage ||
        !RC.buildingDamage.covers(hit.solid.obj)) return null;
    var body = RC.buildingDamage.bodyOf(hit.solid.obj);
    RC.impactDistribution.aircraft(hit.solid, hit.at, c.yaw, speed, hit.tip).forEach(function (b) {
      RC.buildingDamage.rotor(hit.solid.obj, b.point, b.normal, b.energy, b.torn);
    });
    return body;
  }

  /* A helicopter's body breaks the wall where it met it. */
  function dent(c, hit, speed) {
    var energy = 0.5 * HELI_MASS * (speed * speed + hit.climb * hit.climb);
    RC.buildingDamage.rotor(hit.solid.obj, hit.at, hit.normal, energy);
  }

  /* The nearest face of the solid at the point that struck it. */
  function contactNormal(hit) {
    if (hit.normal) return { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z, depth: hit.depth };
    var s = hit.solid, at = hit.at, dx = at.x - s.x, dz = at.z - s.z;
    var x = dx * s.cos - dz * s.sin, z = dx * s.sin + dz * s.cos;
    var px = s.hx - Math.abs(x), pz = s.hz - Math.abs(z), depth, nx, ny = 0, nz;
    if (px < pz) {
      depth = px; nx = x < 0 ? -s.cos : s.cos; nz = x < 0 ? s.sin : -s.sin;
    } else {
      depth = pz; nx = z < 0 ? -s.sin : s.sin; nz = z < 0 ? -s.cos : s.cos;
    }
    var size = s.obj && s.obj.userData && s.obj.userData.size;
    var top = size && size.height ? size.height : s.obj ? 4 : 0;
    if (!s.aircraft && top) {
      var up = top - (at.y - ground(at));
      if (up >= 0 && up < depth) { depth = up; nx = nz = 0; ny = 1; }
    }
    return { x: nx || 0, y: ny, z: nz || 0, depth: Math.max(0, depth) };
  }

  function resolveAir(c, n) {
    var air = c.air || { x: 0, y: 0, z: 0 }, slideX = c.slideX || 0, slideZ = c.slideZ || 0;
    var vx = air.x + c.driftX + slideX, vz = air.z + c.driftZ + slideZ;
    var into = vx * n.x + vz * n.z;
    if (into < 0) c.air = { x: air.x - into * n.x, y: air.y, z: air.z - into * n.z };
  }

  function resolveRotor(c, n) {
    var fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw), slideX = c.slideX || 0, slideZ = c.slideZ || 0;
    var vx = fx * c.speed + c.driftX + slideX, vz = fz * c.speed + c.driftZ + slideZ;
    var into = vx * n.x + vz * n.z;
    if (into >= 0) return;
    vx -= into * n.x; vz -= into * n.z;
    c.speed = vx * fx + vz * fz;
    c.driftX = vx - fx * c.speed - slideX;
    c.driftZ = vz - fz * c.speed - slideZ;
  }

  function separate(c, hit) {
    var n = contactNormal(hit), p = c.mesh.position, out = n.depth + 0.001;
    p.x += n.x * out; p.y += n.y * out; p.z += n.z * out;
    if (n.y) {
      if (n.y > 0 && c.climb < 0 || n.y < 0 && c.climb > 0) c.climb = 0;
      if (c.air && (n.y > 0 && c.air.y < 0 || n.y < 0 && c.air.y > 0)) c.air.y = 0;
    } else if (c.kind === 'plane') resolveAir(c, n);
    else resolveRotor(c, n);
  }

  function separateGround(c) {
    if (!c.scrape) return;
    c.mesh.position.y += c.scrape.depth + 0.001;
    if (c.climb < 0) c.climb = 0;
    if (c.air && c.air.y < 0) c.air.y = 0;
  }

  /* Protected: separate the contact and remove only velocity into it. The
     pilot keeps tangential motion, attitude and control. Ground and vehicle
     contacts continue through the ordinary settling code in fly(). */
  function spare(c, cause) {
    if (cause === 'solid' && c.struck) {
      var hit = c.struck;
      /* one prolonged contact breaks the wall once, not once a frame */
      if (c.contact !== hit.solid) { c.contact = hit.solid; gash(c, c.speed); }
      separate(c, hit);
    } else if (cause === 'scrape') separateGround(c);
    return false;
  }

  function crash(c, cause) {
    if (!c || c !== flying || RC.app.getState() !== 'play') return false;
    if (RC.cheats && RC.cheats.protectsVehicle(c.mesh)) {
      return spare(c, cause || (c.struck ? 'solid' : 'ground'));
    }
    var at = c.mesh.position, d = c.mesh.userData.rotorDamage;
    wrecked = c;
    /* said once, while the pilot's seat is still taken */
    window.dispatchEvent(new CustomEvent('rc:vehicle-destroyed', { detail: {
      mesh: c.mesh, position: c.mesh.getWorldPosition(v3()),
      cause: d && (d.lift < 1 || d.yaw < 1) ? 'rotor' : 'crash' } }));
    var speed = c.speed;
    var burst = at.clone();
    var isJet = !!c.mesh.userData.jet;
    /* capture the jet's motion before release() zeroes speed and climb */
    if (isJet && RC.jetWreck) RC.jetWreck.launch(c, speed);
    release(c);
    if (isJet && RC.jetWreck) {
      /* js/jet-wreck.js carries the wreck through the breach and settles
         it on what still stands; js/models/jet-wreck.js sheds debris */
      if (RC.models && RC.models.jetWreck) {
        RC.models.jetWreck.burst(burst, speed, c.yaw);
      }
    } else {
      c.mesh.rotation.set(-0.16, c.yaw, c.roll < 0 ? -0.38 : 0.38);
    }
    c.burnt = RC.carFirefx.burnt(c.mesh);
    RC.core.scene.add(c.burnt.group);
    RC.player.state.heading = c.yaw;
    if (RC.cheats && RC.cheats.invincible) {
      RC.player.state.pos.copy(RC.cheats.escape(at, c.yaw, 10));
      RC.player.hideBody(false);
    } else RC.app.die(burst);
    var struck = RC.blast ? gash(c, speed) : null;
    if (RC.blast) RC.blast.detonate({ x: burst.x, y: burst.y + 1, z: burst.z },
      { kind: 'rocket', spared: struck });
    /* after charring: the wings that meet a wall stay outside it */
    if (isJet && struck && RC.models && RC.models.jetWreck) RC.models.jetWreck.shear(c.mesh);
    return true;
  }

  /* The pilot is back. His wreck stays where it came down until it has been
     left long enough (vehicle-respawn.js), or a new round. */
  /* ---- the warhead's flash (warhead-special.js) ---- */

  /* what this machine decides about: all that no friend flies */
  function flashable() {
    return list.filter(function (c) { return !c.burnt && !c.remote; })
      .concat(sky.filter(function (s) { return !s.burnt; }));
  }

  /* A wreck at once, falling from where it is, with no explosion of its own.
     The vehicle damage switch spares the craft and invincibility its pilot,
     each by itself. */
  function flash(c) {
    var cheats = RC.cheats, piloted = c === flying;
    var spared = !!cheats && cheats.protectsVehicle(c.mesh);
    var mortal = !(cheats && cheats.invincible);
    if (spared && !(piloted && mortal)) return false;
    var mesh = c.mesh, at = mesh.position.clone();
    var aloft = at.y > ground(at) + 1;
    if (!spared && list.indexOf(c) >= 0) {
      window.dispatchEvent(new CustomEvent('rc:vehicle-destroyed', { detail: {
        mesh: mesh, position: at.clone(), cause: 'warhead' } }));
    }
    /* before release() takes the motion away; one overhead has only its round */
    RC.jetWreck.launch(c.yaw === undefined ? { mesh: mesh, yaw: mesh.rotation.y } : c,
      c.yaw === undefined ? c.v : c.speed);
    if (piloted) release(c);
    silence(c);
    /* its smoke stays where it is lit: none for one that has yet to fall */
    if (!spared) {
      c.burnt = RC.carFirefx.burnt(mesh, { plain: aloft });
      RC.core.scene.add(c.burnt.group);
    }
    c.grounded = true;
    if (piloted) {
      if (mortal) RC.app.die(at);
      else {
        RC.player.state.pos.copy(cheats.escape(at, c.yaw, 10));
        RC.player.state.speed = 0;
        RC.player.hideBody(false);
      }
    }
    return true;
  }

  function recover() {
    if (wrecked) still();
    wrecked = null;
  }

  /* ---- one a friend flies (lan/aircraft.js) ---- */

  function pose(c, s, dt) {
    c.mesh.position.set(s.x, s.y, s.z);
    c.mesh.rotation.set(s.pitch, s.yaw, s.roll);
    c.yaw = s.yaw;
    c.speed = s.speed;
    c.grounded = s.grounded;
    /* a wing shows its pilot's throttle; the rotors only whether they turn */
    c.power = c.kind === 'plane' ? s.power : s.grounded && Math.abs(s.speed) < 1 ? 0.6 : 1;
    animate(c, dt);
  }

  /* nobody flies it any more */
  function idle(c) {
    c.to = null;
    c.power = c.speed = c.climb = 0;
    animate(c, 0);
    silence(c);
  }

  function wreck(c) {
    idle(c);
    c.remoteWreck = true;
    c.burnt = RC.carFirefx.burnt(c.mesh);
    RC.core.scene.add(c.burnt.group);
    RC.audio.explosion(c.mesh.position.distanceTo(RC.player.state.pos));
  }

  function unwreck(c) {
    if (c.burnt) RC.carFirefx.remove(c.burnt);
    c.burnt = null;
    c.remoteWreck = false;
  }

  /* back on its stand, whole */
  function stand(c) {
    unwreck(c);
    if (RC.jetWreck) RC.jetWreck.clear(c.mesh);
    if (c.mesh.userData.jet) {
      if (RC.models && RC.models.jetWreck) RC.models.jetWreck.mend();
    }
    if (RC.panelDeformation) RC.panelDeformation.repair(c.mesh);
    silence(c);
    park(c);
  }

  function watch(c) {
    camAt = null;
    view = 'chase';
    list.forEach(function (x) { if (x.ring) x.ring.visible = false; });
    if (ui) ui.board.hidden = true;
    lastPrompt = null;
    look(c, 0);
  }

  function kick() {
    var c = flying;
    if (!c) return;
    leave(c);
  }

  /* ---- camera and instruments ---- */

  function look(c, dt) {
    var cam = RC.camera.camera, p = c.mesh.position;
    var fwd = v3(-Math.sin(c.yaw), 0, -Math.cos(c.yaw));
    c.mesh.updateMatrixWorld();
    var drag = RC.camera.flightLook ? RC.camera.flightLook(dt) : { yaw: 0, pitch: 0 };
    if (c.mesh.userData.cabinView) c.mesh.userData.cabinView(view === 'cockpit');
    if (view === 'cockpit') {
      camAt = null;                /* the chase view starts afresh, behind */
      var eye = c.mesh.userData.cockpit.eye || c.mesh.userData.cockpit;
      cam.position.copy(c.mesh.localToWorld(v3(eye.x, eye.y, eye.z)));
      cam.up.set(0, 1, 0).applyQuaternion(c.mesh.quaternion);
      /* the head turns in the cabin, whichever way up that is */
      /* a pilot's eyes rest a little below level, panel in sight */
      var gaze = v3(0, c.mesh.userData.cabinView ? -1.4 : -0.2, -8).applyEuler(new THREE.Euler(drag.pitch, -drag.yaw, 0, 'YXZ'));
      cam.lookAt(c.mesh.localToWorld(gaze.add(v3(eye.x, eye.y, eye.z))));
    } else {
      var back = c.mesh.userData.jet ? 19 : c.kind === 'plane' ? 15 : 14;
      /* the camera follows the body, which stays put when a wing rolls */
      if (c.kind === 'plane') p = middle(c).add(p).sub(v3(0, 1.4, 0));
      /* dragged, the view goes round the aircraft and under or over it */
      var way = fwd.clone().applyAxisAngle(v3(0, 1, 0), -drag.yaw);
      var want = p.clone().addScaledVector(way, -back);
      want.y += 5.5 - Math.sin(drag.pitch) * back;
      if (c.kind === 'heli') overlook(v3(p.x, p.y + 1.8, p.z), want);
      if (!camAt) camAt = want.clone();
      camAt.lerp(want, 1 - Math.exp(-dt * 8));
      /* never left far behind at speed */
      if (camAt.distanceTo(want) > 4) camAt.sub(want).setLength(4).add(want);
      camAt.y = Math.max(camAt.y, ground(camAt) + 1);
      cam.position.copy(camAt);
      cam.position.y += shaking(c) * 2;
      cam.up.set(0, 1, 0);
      cam.lookAt(p.x + way.x * 4, p.y + 1.8, p.z + way.z * 4);
    }
    if (cam.fov !== 65) {
      cam.fov = 65;
      cam.updateProjectionMatrix();
    }
  }

  /* Where a building stands between the helicopter and the view (the apron
     hangar beside the pads), the view steps round to one side of it, and
     failing that goes up until it looks over it. */
  function overlook(from, want) {
    if (!RC.car.solidsNear) return;
    var buildings = RC.car.solidsNear(from.x, from.z, from.distanceTo(want)).filter(function (s) {
      return RC.rotorStrike.handles(s.obj);
    });
    var back = v3(want.x - from.x, 0, want.z - from.z).normalize();
    var tail = from.clone().addScaledVector(back, TAIL), at = v3();
    function hidden(eye, points) {
      return points.some(function (point) {
        var steps = Math.ceil(point.distanceTo(eye) / 0.5);
        for (var i = 1; i <= steps; i++) {
          at.lerpVectors(point, eye, i / steps);
          if (buildings.some(function (s) { return within(s, at, roofOf(s.obj)); })) return true;
        }
        return false;
      });
    }
    var whole = [from, tail], eye = v3();
    if (!hidden(want, whole)) return;
    for (var i = 0; i < SWINGS.length; i++) {
      eye.copy(want).sub(from).applyAxisAngle(v3(0, 1, 0), SWINGS[i]).add(from);
      if (!hidden(eye, whole)) { want.copy(eye); return; }
    }
    /* over the roof, for all of it or at least the cabin; inside a building
       no height helps: leave it where it was */
    [whole, [from]].some(function (points) {
      eye.copy(want);
      while (eye.y - want.y < RISE && hidden(eye, points)) eye.y += 1;
      if (hidden(eye, points)) return false;
      want.copy(eye);
      return true;
    });
  }

  /* How high a building really stands: a curved or pitched roof goes well
     over the walls its size tells of. */
  function roofOf(obj) {
    var top = roofs.get(obj);
    if (top === undefined) {
      var box = new THREE.Box3().setFromObject(obj);
      top = box.isEmpty() ? null : box.max.y - box.min.y;
      roofs.set(obj, top);
    }
    return top;
  }

  /* a screen without a mouse has the pads, so name those */
  function byTouch() { return !window.matchMedia('(hover:hover) and (pointer:fine)').matches; }

  /* still heading the way it was parked, nose to the runway: straight on
     from here runs off the far side */
  function acrossRunway(c) {
    if (!c.home) return false;
    var p = c.mesh.position;
    return Math.cos(c.yaw - c.homeYaw) > 0.5 && Math.hypot(p.x - c.home.x, p.z - c.home.z) < 60;
  }

  /* on its skids: how far the rotor has come, then what lifts it */
  function liftCue(c, damage, lifting) {
    var ready = RC.helicopterControls.readiness(c);
    var rotor = damage && (damage.lift < 1 || damage.yaw < 1) ? 'Damaged rotor' : 'Rotor';
    if (ready >= 1) return lifting ? '' : rotor + ' ready \u00b7 hold ' + (byTouch() ? 'Up' : 'Space');
    return rotor + ' ' + Math.floor(ready * 100) + '% \u00b7 ' +
      (lifting ? 'lifts when ready, keep holding' : 'spinning up\u2026');
  }

  /* what he has to know just now; how to fly is js/flight-guide.js's */
  function hint(c, lifting) {
    var t = byTouch();
    if (c.kind === 'heli') {
      var damage = c.mesh.userData.rotorDamage;
      if (damage && c.grounded && damage.lift <= 0.75) {
        return 'Rotor broken · ' + (t ? 'step out' : keyName() + ' to step out');
      }
      if (damage && damage.failed) return 'Rotor broken · losing lift';
      if (damage && !c.grounded && damage.yaw < 1) return 'Tail rotor damaged · spinning \u00b7 get down gently';
      if (damage && !c.grounded && damage.lift < 1) return 'Rotor damaged · land gently';
      return c.grounded ? liftCue(c, damage, lifting) : '';
    }
    var w = wing(c);
    if (c.grounded && c.speed < 1) return c.mesh.userData.jet && acrossRunway(c) ? 'Turn left onto the runway first' : '';
    if (c.grounded && c.speed < w.rotate - 3 && acrossRunway(c)) {
      return 'Turn left onto the runway now (' + (t ? '\u25c0' : 'A') + '), or ' + (t ? 'Slow' : 'S') + ' to stop';
    }
    if (c.grounded && c.speed < w.rotate - 3) return c.power > 0.9 ? 'Keep straight, gaining speed' :
      'Taxi south, turn left onto the runway, then full power';
    if (c.grounded) return t ? 'Hold Up to take off (or Slow to brake)' : 'Hold Space to take off (or S to cut power and brake)';
    if (Math.abs(c.roll) > 1.9) return 'Upside down \u00b7 hold ' + (t ? '\u25c0 or \u25b6' : 'A or D') + ' to roll upright';
    return '';
  }

  /* the stall horn, in words */
  function stalling(c) {
    if (c.kind !== 'plane' || c.grounded || !c.warned) return '';
    var t = byTouch(), push = t ? 'Down' : 'Shift', more = t ? 'Power' : 'W';
    return c.stalled ? 'STALL \u00b7 hold ' + push + ' to unload the wing, add power (' + more + ')' :
      'STALL WARNING \u00b7 ease the turn, ' + push + ' nose down, ' + more + ' power';
  }

  function moveFlaps() {
    if (flying && flying.kind === 'plane') flying.flaps = ((flying.flaps || 0) + 1) % 3;
  }

  function readout(c) {
    var p = c.mesh.position;
    /* standing on a car he goes as fast as it carries him */
    var pace = c.seated ? Math.hypot(Math.sin(c.yaw) * c.speed - c.driftX, Math.cos(c.yaw) * c.speed - c.driftZ) : Math.abs(c.speed);
    var text = Math.round(pace * 3.6) + ' km/h \u00b7 height ' +
      Math.round(Math.max(0, p.y - ground(p))) + ' m \u00b7 ' +
      (c.climb >= 0 ? '+' : '') + c.climb.toFixed(1) + ' m/s' +
      (c.kind === 'plane' ? ' \u00b7 power ' + Math.round(c.power * 100) + '% \u00b7 flaps ' +
        ['up', 'half', 'full'][c.flaps || 0] : '');
    if (ui.values.textContent !== text) ui.values.textContent = text;
    var tip = hint(c, held().up), warn = stalling(c) || warning(c);
    ui.flaps.hidden = c.kind !== 'plane';
    if (ui.warn.textContent !== warn) ui.warn.textContent = warn;
    ui.warn.hidden = !warn;
    if (ui.hint.textContent !== tip) ui.hint.textContent = tip;
    ui.hint.hidden = !tip;
    if (RC.flightGuide) RC.flightGuide.update(c, p.y - ground(p));
    ui.out.hidden = !(c.grounded && Math.abs(c.speed) < 1);
  }

  /* the ring at the door; also for a craft that joins the list later */
  function ringFor(c) {
    if (c.ring) return;
    var ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.8, 28),
      new THREE.MeshBasicMaterial({ color: 0xffd23c, transparent: true, opacity: 0.9, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.raycast = function () {};
    ring.visible = false;
    RC.core.scene.add(ring);
    c.ring = ring;
  }

  function build() {
    if (ui) return;
    var style = document.createElement('style');
    style.textContent =
      'body.flying #hud > :not(.top-right):not(.minimap), body.flying #player-enter-exit, body.flying .combat-choice,' +
      ' body.flying #btn-fire, body.flying #btn-aim' +
      ' { display:none !important }' +
      '.fly-ui { position:fixed; z-index:20; font:bold 15px system-ui,sans-serif; color:#fff }' +
      '.fly-ui[hidden], .fly-ui [hidden] { display:none !important }' +
      '.fly-ui button { min-width:52px; min-height:48px; padding:0 14px; border:0; border-radius:10px;' +
      ' background:rgba(20,30,44,.82); color:#fff; font:inherit; touch-action:none; user-select:none }' +
      '#fly-board { left:50%; bottom:22%; transform:translateX(-50%) }' +
      '#fly-read { left:50%; bottom:10px; transform:translateX(-50%); text-align:center;' +
      ' background:rgba(20,30,44,.78); padding:8px 16px; border-radius:12px; max-width:56vw }' +
      '#fly-read small { display:block; font-weight:normal; margin-top:3px }' +
      '#fly-edge { left:50%; top:22%; transform:translateX(-50%); width:max-content; max-width:90vw;' +
      ' text-align:center; font-size:19px; background:rgba(176,32,24,.92); padding:10px 18px; border-radius:12px }' +
      '.fly-pad { position:fixed; bottom:10px; display:grid; grid-template-columns:1fr 1fr; gap:8px }' +
      '@media (hover:hover) and (pointer:fine) { .fly-pad { display:none } }' +
      /* the satnav keeps the bottom right corner */
      '.fly-pad + .fly-pad { right:124px !important; grid-template-columns:1fr }' +
      /* narrowest phones: slimmer buttons, so Up and Down clear the others */
      '@media (max-width:359px) { .fly-pad button { min-width:48px; padding:0 6px; font-size:14px }' +
      ' .fly-pad + .fly-pad { right:106px !important } }' +
      /* only where the touch pads stand under it */
      '@media (max-width:760px) { #fly-read { max-width:92vw; width:max-content } }' +
      /* above the three rows of pads; a low screen has room for them in two */
      '@media (max-width:760px) and (hover:none), (max-width:760px) and (pointer:coarse) { #fly-read { bottom:186px } }' +
      '@media (max-width:760px) and (max-height:420px) { .fly-pad { grid-template-columns:1fr 1fr 1fr }' +
      ' .fly-pad button:nth-child(6) { order:1 } .fly-pad button:nth-child(n+3):nth-child(-n+5) { order:2 }' +
      ' .fly-pad + .fly-pad { grid-auto-flow:column; grid-template-columns:none; grid-template-rows:auto auto } }' +
      '@media (max-width:760px) and (max-height:420px) and (hover:none), (max-width:760px) and (max-height:420px) and (pointer:coarse) { #fly-read { bottom:128px } }';
    document.head.appendChild(style);
    function el(tag, id, parent, text) {
      var e = document.createElement(tag);
      if (id) e.id = id;
      if (text) e.textContent = text;
      (parent || document.body).appendChild(e);
      return e;
    }
    var boardBtn = el('div', 'fly-board');
    boardBtn.className = 'fly-ui';
    var button = el('button', null, boardBtn);
    button.type = 'button';
    button.addEventListener('click', function () { board(); });
    var panel = el('div');
    panel.className = 'fly-ui';
    var read = el('div', 'fly-read', panel);
    read.className = 'fly-ui';
    var values = el('div', null, read), tip = el('small', null, read);
    var alarm = el('div', 'fly-edge', panel);
    alarm.className = 'fly-ui';
    alarm.setAttribute('role', 'alert');
    alarm.hidden = true;
    var out = el('button', 'fly-out', read, byTouch() ? 'Step out' : 'Step out \u00b7 ' + keyName());
    out.type = 'button';
    out.addEventListener('click', stepOut);
    function pad(side, names) {
      var box = el('div', null, panel);
      box.className = 'fly-pad';
      box.style[side] = '10px';
      names.forEach(function (n) {
        var b = el('button', 'fly-' + n[0], box, n[1]);
        b.type = 'button';
        function set(on) { return function (e) { e.preventDefault(); touch[n[0]] = on; }; }
        b.addEventListener('pointerdown', set(true));
        ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (t) { b.addEventListener(t, set(false)); });
      });
    }
    pad('left', [['left', '\u25c0'], ['right', '\u25b6'], ['yawL', 'Yaw \u25c0'], ['yawR', 'Yaw \u25b6'],
      ['less', 'Slow'], ['more', 'Power']]);
    pad('right', [['up', 'Up'], ['down', 'Down'], ['flaps', 'Flaps']]);
    var flaps = document.getElementById('fly-flaps');
    flaps.addEventListener('click', moveFlaps);
    boardBtn.hidden = panel.hidden = true;
    ui = { board: { set textContent(t) { button.textContent = t; }, set hidden(h) { boardBtn.hidden = h; } },
      panel: panel, values: values, hint: tip, out: out, warn: alarm, flaps: flaps };
    list.forEach(ringFor);
    window.addEventListener('keydown', function (e) {
      if (e.repeat || RC.app.getState() !== 'play') return;
      if (flying && RC.data.inputMap.keys.camera.indexOf(e.code) !== -1) view = view === 'chase' ? 'cockpit' : 'chase';
      if (flying && (RC.data.inputMap.keys.flaps || []).indexOf(e.code) !== -1) moveFlaps();
    });
  }

  /* ---- the frame ---- */

  function update(dt) {
    if (!flying) return;
    var c = flying, step = Math.min(dt, 0.05);
    var n = Math.max(1, Math.ceil(Math.abs(c.speed) * step / 0.7));
    for (var i = 0; i < n && flying; i++) fly(c, step / n);
    if (!flying) return;
    animate(c, step);
    var ps = RC.player.state;
    ps.pos.copy(c.mesh.position);
    ps.heading = c.yaw;
    ps.speed = c.speed;
    look(c, step);
    readout(c);
  }

  function silence(c) {
    if (c.mesh.userData.stopSound) c.mesh.userData.stopSound();
  }

  function quiet() {
    list.forEach(silence);
    sky.forEach(silence);
    if (ui) {
      ui.board.hidden = true;
      lastPrompt = null;
    }
    touch = {};
  }

  function reset() {
    if (flying) leave(flying);
    recover();
    if (RC.jetWreck) RC.jetWreck.clear();
    if (RC.models && RC.models.jetWreck) RC.models.jetWreck.clear();
    /* a friend's wreck stays as long as he says (lan/aircraft.js) */
    list.forEach(function (c) { if (!c.remoteWreck) stand(c); });
    sky.forEach(unwreck);
  }

  return {
    /* 'chase' or 'cockpit' (models/vehicle-cabins.js) */
    get view() { return view; },
    crafts: function () { return list; },
    pose: pose, lie: lie, edge: edge, warning: warning, hint: hint, still: idle, wreck: wreck, stand: stand, watch: watch, look: look,
    kick: kick, flashable: flashable, flash: flash,
    reach: reach, stepOut: stepOut,
    active: function () { return !!flying; },
    update: update,
    ambient: ambient, destroy: crash, recover: recover, hurt: hurt,
    quiet: quiet, reset: reset, board: board,
    /* a spare aircraft joins the list (js/host-spawn-vehicles.js); appended
       last, so the map's craft keep their LAN numbers */
    add: add,
    get craft() { return flying; }
  };
})();
