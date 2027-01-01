/* Real Car — js/flight.js: flying the aeroplane and the helicopter at the
 * airport, and the two that pass over the town.
 *
 * RC.flight = { active(), update(dt), ambient(dt), quiet(), reset(),
 *               board(kind), destroy(craft), recover(), craft,
 *               hurt(craft, rotorDamage, dt) }
 * A destroyed craft is announced once as window 'rc:vehicle-destroyed'
 * {mesh, position, cause: 'rotor' | 'crash'}.
 *
 * On foot, walk to the marked door and press E (or tap the button). Aboard,
 * one set of controls serves both: W/S power or forward and back, A/D turn,
 * Space up, Shift down, Z view, E step out once it stands still.
 * The plane needs a take-off run and speed to stay up; the helicopter lifts
 * straight and hovers when left alone. A hard or crooked landing, or a
 * building or tree in the way, wrecks it; the wreck lies
 * there until vehicle-respawn.js puts a whole one on its stand.
 * While aboard, player.state stays 'foot' with pos following the aircraft,
 * so the map follows; app.js leaves walking, weapons and police alone. */
window.RC = window.RC || {};
RC.flight = (function () {
  'use strict';

  var G = 9.81, CEILING = 160;
  /* How a fixed wing flies: thrust and drag, the speeds it lifts off and
     stalls at, wheel brakes, bank and roll rate, how tightly a bank turns
     it, the steepest climb and descent, and the sink a landing bears. */
  var PROP = { steer: 9, curve: 1, thrust: 7, drag: 0.0016, top: 58, rotate: 27, stall: 22, brake: 6, airbrake: 0,
    bank: 0.6, roll: 1.1, turn: 1, climb: 0.24, sink: -0.11, flare: -0.11, pitch: 0.3, hard: -4.5,
    ceiling: CEILING, easy: 35, homeBank: 0.75, ahead: 0, grace: 10 };
  var JET = { steer: 18, curve: 1.6, thrust: 15, drag: 0.0021, top: 84, rotate: 34, stall: 29, brake: 14, airbrake: 4,
    bank: 1.15, roll: 2.6, turn: 1.4, climb: 0.42, sink: -0.17, flare: -0.07, pitch: 0.6, hard: -6,
    ceiling: 230, easy: 48, homeBank: 1.15, ahead: 1.5, grace: 4 };
  function wing(c) { return c.mesh.userData && c.mesh.userData.jet ? JET : PROP; }
  /* The flight area, in m from the middle of the map either way. The hills
     stand at 585 and the ground ends at 1200: past AREA the pilot has GRACE
     seconds to turn back, then (or past FAR at once) is turned back until
     inside HOME. Nothing out there hurts. A jet is warned by where it will
     be, and has less time. */
  var AREA = 700, HOME = 640, FAR = 950, GRACE = 10;
  var list = [], flying = null, ready = false, sky = [], skyTime = 0;
  var ui = null, wrecked = null, view = 'chase', camAt = null, lastPrompt = null;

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
    return craft;
  }

  function park(c) {
    if (c.mesh.userData.resetRotors) c.mesh.userData.resetRotors();
    c.taken = false;
    c.mesh.position.copy(c.home);
    c.mesh.rotation.set(0, c.homeYaw, 0);
    c.mesh.visible = true;
    c.yaw = c.homeYaw;
    c.speed = c.climb = c.power = c.pitch = c.roll = c.spin = 0;
    c.grounded = true;
    c.seen = null;
    c.lean = c.nod = c.yawRate = c.driftX = c.driftZ = 0;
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

  function held() {
    var k = RC.core.input.keys, map = RC.data.inputMap.keys, t = RC.core.input.touch;
    function any(codes) { return codes.some(function (c) { return k[c]; }); }
    return {
      more: any(map.accelerate) || !!touch.more, less: any(map.brake) || !!touch.less,
      turn: (any(map.steerRight) || touch.right ? 1 : 0) - (any(map.steerLeft) || touch.left ? 1 : 0) +
        (t && t.stick ? t.stick.x : 0),
      up: !!(k.Space || touch.up), down: !!(k.ShiftLeft || k.ShiftRight || touch.down)
    };
  }

  var touch = {};

  function still() {
    var input = RC.core.input;
    Object.keys(input.keys).forEach(function (c) { input.keys[c] = false; });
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

  /* the ring at the door, and the offer to get in */
  function walkUp() {
    if (!list.length) return;
    build();
    var ps = RC.player && RC.player.state, playing = RC.app.getState() === 'play';
    list.forEach(function (c) {
      var door = doorAt(c);
      c.ring.position.set(door.x, ground(door) + 0.06, door.z);
      c.ring.visible = playing && !!ps && ps.mode === 'foot' && !!ps.pos &&
        Math.hypot(door.x - ps.pos.x, door.z - ps.pos.z) < 60;
    });
    var c = playing && near();
    var prompt = c ? (c.remote ? 'Ride in the ' : 'Board the ') + name(c) + (byTouch() ? '' : ' \u00b7 E') : '';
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
    still();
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
    list.forEach(function (x) { x.ring.visible = false; });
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
    c.power = c.speed = c.climb = 0;
    animate(c, 0);
    ui.panel.hidden = true;
    document.body.classList.remove('flying');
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

  function fly(c, dt) {
    var p = c.mesh.position, k = edge(c, held(), dt), turn = clamp(k.turn, -1, 1);
    var floor = ground(p), vy = 0;
    if (c.kind === 'plane') {
      var w = wing(c);
      c.power = clamp(c.power + ((k.more ? 1 : 0) - (k.less ? 1 : 0)) * 0.7 * dt, 0, 1);
      var closed = k.less && c.power === 0;
      var drag = w.drag * c.speed * c.speed +
        (c.grounded ? 0.5 + (closed ? w.brake : 0) : closed ? w.airbrake : 0);
      c.speed = clamp(c.speed + (Math.pow(c.power, w.curve) * w.thrust - drag - (c.grounded ? 0 : G * Math.sin(c.pitch))) * dt, 0, w.top);
      if (c.grounded) {
        c.roll = 0;
        c.yaw -= turn * Math.min(c.speed, w.steer) / 12 * dt;
        /* the nose comes up only once there is air enough under the wings */
        c.pitch = toward(c.pitch, k.up && c.speed > w.rotate - 3 ? 0.17 : 0, 0.25 * dt);
        if (c.speed > w.rotate && c.pitch > 0.08) c.grounded = false;
      } else {
        c.roll = toward(c.roll, -turn * (c.guided ? w.homeBank : w.bank), w.roll * dt);
        c.yaw += G * Math.tan(c.roll) * w.turn / Math.max(c.speed, 18) * dt;
        /* a descent it can land from; near the ground a jet flares itself */
        var want = k.up ? w.climb : k.down ? (p.y - floor < 14 ? w.flare : w.sink) : 0;
        if (p.y > w.ceiling) want = Math.min(want, 0);
        var lack = Math.max(0, w.stall - c.speed);
        if (lack) want = -0.35;              /* stalled: the nose drops */
        c.pitch = toward(c.pitch, want, (lack ? 0.6 : w.pitch) * dt);
        vy = c.speed * Math.sin(c.pitch) - lack * 0.9;
      }
    } else {
      c.power = 1;
      var previousClimb = c.climb, damage = c.mesh.userData.rotorDamage;
      var up = c.spin > 0.9 && (!damage || damage.lift > 0.75);
      if (damage) hurt(c, damage, dt);
      var failed = damage && damage.failed;
      c.climb = toward(c.climb, up && k.up && p.y < CEILING ? 6 * (damage ? damage.lift : 1) : k.down ? -3.5 : up ? 0 : -2, 7 * dt);
      if (c.grounded && c.climb > 0.5) c.grounded = false;
      if (c.grounded) {
        c.climb = Math.max(0, c.climb);
        c.speed = c.pitch = c.roll = 0;
      } else if (failed) {
        /* no control left: it keeps its way, rolls over and drops */
        c.climb = Math.max(-32, previousClimb - G * dt);
        c.pitch = toward(c.pitch, -0.55, 0.5 * dt);
        c.roll = toward(c.roll, c.lean > 0 ? 1.2 : -1.2, 0.8 * dt);
        vy = c.climb;
      } else {
        var go = k.more ? 30 : k.less ? -8 : 0;
        c.speed = toward(c.speed, go, (go ? 6 : 8) * dt);
        c.yaw -= turn * 0.9 * dt;
        c.pitch = toward(c.pitch, (k.more ? -0.16 : k.less ? 0.13 : 0) + c.nod, 0.3 * dt);
        c.roll = toward(c.roll, c.lean - turn * 0.18 * Math.min(1, Math.abs(c.speed) / 12), 0.5 * dt);
        vy = c.climb;
      }
    }
    c.climb = c.kind === 'plane' ? vy : c.climb;
    var flat = c.speed * (c.kind === 'plane' ? Math.cos(c.pitch) : 1);
    p.x += -Math.sin(c.yaw) * flat * dt;
    p.z += -Math.cos(c.yaw) * flat * dt;
    p.y += vy * dt;
    p.x += c.driftX * dt;
    p.z += c.driftZ * dt;
    /* on, or against, a car (js/aircraft-contact.js) */
    var on = RC.aircraftContact && RC.aircraftContact.press(c, k, dt);
    if (on && on.crash) return crash(c);
    floor = ground(p);
    if (c.grounded) p.y = floor;
    else if (p.y <= floor && vy >= 0) p.y = floor;       /* just lifting off */
    else if (p.y <= floor) {
      /* touching down */
      var hard = vy < (c.kind === 'plane' ? wing(c).hard : -4.5) || Math.abs(c.roll) > 0.35 || c.pitch < -0.18 ||
        (c.kind === 'heli' && Math.abs(c.speed) > 10);
      p.y = floor;
      if (hard) return crash(c);
      c.grounded = true;
      c.yawRate = c.driftX = c.driftZ = 0;
      c.pitch = c.roll = c.climb = 0;
    }
    var shake = shaking(c);
    c.mesh.rotation.set(c.pitch + shake * 0.5, c.yaw, c.roll + shake);
    if (strikes(c)) crash(c);
  }

  /* unequal blades beat the whole airframe */
  function shaking(c) {
    var d = c.mesh.userData.rotorDamage;
    return d ? d.imbalance * 0.035 * c.spin * Math.sin(skyTime * 39) : 0;
  }

  /* A wing, nose or tail inside something that stands. */
  function strikes(c) {
    var p = c.mesh.position;
    if (!RC.car.solidsNear || (c.grounded && Math.abs(c.speed) < 1)) return false;
    var solids = RC.car.solidsNear(p.x, p.z, 10);
    c.mesh.updateMatrixWorld();
    c.struck = null;
    function hits(local, tip) {
      var at = c.mesh.localToWorld(local.clone());
      return solids.some(function (s) {
        if (s.aircraft && (s.aircraft === c.mesh || at.y < s.minY || at.y > s.maxY)) return false;
        if (tip && RC.rotorStrike.handles(s.obj)) return false;
        /* cars give way (js/aircraft-contact.js); the blades still strike them */
        if (!tip && c.kind === 'heli' && s.obj && s.obj.userData && s.obj.userData.wheels) return false;
        var size = s.obj && s.obj.userData && s.obj.userData.size;
        var top = size && size.height ? size.height : s.obj ? 4 : 0;
        if (!s.aircraft && at.y - ground(at) > top) return false;
        var dx = at.x - s.x, dz = at.z - s.z;
        var inside = Math.abs(dx * s.cos - dz * s.sin) < s.hx && Math.abs(dx * s.sin + dz * s.cos) < s.hz;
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
    if (c.kind !== 'plane' || !hit || !hit.solid.obj || !RC.buildingDamage ||
        !RC.buildingDamage.covers(hit.solid.obj)) return null;
    var body = RC.buildingDamage.bodyOf(hit.solid.obj);
    RC.impactDistribution.aircraft(hit.solid, hit.at, c.yaw, speed, hit.tip).forEach(function (b) {
      RC.buildingDamage.rotor(hit.solid.obj, b.point, b.normal, b.energy, b.torn);
    });
    return body;
  }

  function crash(c) {
    if (!c || c !== flying || RC.app.getState() !== 'play') return false;
    var at = c.mesh.position, d = c.mesh.userData.rotorDamage;
    wrecked = c;
    /* said once, while the pilot's seat is still taken */
    window.dispatchEvent(new CustomEvent('rc:vehicle-destroyed', { detail: {
      mesh: c.mesh, position: c.mesh.getWorldPosition(v3()),
      cause: d && (d.lift < 1 || d.yaw < 1) ? 'rotor' : 'crash' } }));
    var speed = c.speed;
    release(c);
    /* a jet's wreck comes down; it does not hang on the wall it struck */
    var burst = at.clone();
    if (c.mesh.userData.jet) at.y = ground(at);
    c.mesh.rotation.set(-0.16, c.yaw, c.roll < 0 ? -0.38 : 0.38);
    c.burnt = RC.carFirefx.burnt(c.mesh);
    RC.core.scene.add(c.burnt.group);
    RC.player.state.heading = c.yaw;
    if (RC.cheats && RC.cheats.invincible) {
      RC.player.state.pos.copy(RC.cheats.escape(at, c.yaw, 10));
      RC.player.hideBody(false);
    } else RC.app.die(burst);
    if (RC.blast) RC.blast.detonate({ x: burst.x, y: burst.y + 1, z: burst.z },
      { kind: 'rocket', spared: gash(c, speed) });
    return true;
  }

  /* The pilot is back. His wreck stays where it came down until it has been
     left long enough (vehicle-respawn.js), or a new round. */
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
    if (view === 'cockpit') {
      var eye = c.mesh.userData.cockpit.eye || c.mesh.userData.cockpit;
      cam.position.copy(c.mesh.localToWorld(v3(eye.x, eye.y, eye.z)));
      cam.up.set(0, 1, 0).applyQuaternion(c.mesh.quaternion);
      cam.lookAt(c.mesh.localToWorld(v3(eye.x, eye.y - 0.2, eye.z - 8)));
    } else {
      var police = c.mesh.userData.police;
      var back = c.mesh.userData.jet ? 19 : c.kind === 'plane' ? 15 : police ? 9 : 14;
      var want = p.clone().addScaledVector(fwd, -back);
      /* Keep the apron hangar behind the camera at the police pad. */
      if (police) want.addScaledVector(v3(fwd.z, 0, -fwd.x), 6);
      want.y += 5.5;
      if (!camAt) camAt = want.clone();
      camAt.lerp(want, 1 - Math.exp(-dt * 8));
      /* never left far behind at speed */
      if (camAt.distanceTo(want) > 4) camAt.sub(want).setLength(4).add(want);
      camAt.y = Math.max(camAt.y, ground(camAt) + 1);
      cam.position.copy(camAt);
      cam.position.y += shaking(c) * 2;
      cam.up.set(0, 1, 0);
      cam.lookAt(p.x + fwd.x * 4, p.y + 1.8, p.z + fwd.z * 4);
    }
    if (cam.fov !== 65) {
      cam.fov = 65;
      cam.updateProjectionMatrix();
    }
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

  function hint(c) {
    var t = byTouch();
    if (c.kind === 'heli') {
      var damage = c.mesh.userData.rotorDamage;
      if (damage && c.grounded && damage.lift <= 0.75) {
        return 'Rotor broken · ' + (t ? 'step out' : 'E to step out');
      }
      if (damage && damage.failed) return 'Rotor broken · losing lift';
      if (damage && !c.grounded && damage.yaw < 1) return 'Tail rotor damaged · spinning \u00b7 get down gently';
      if (damage && !c.grounded && damage.lift < 1) return 'Rotor damaged · land gently';
      if (c.spin <= 0.9 && c.grounded) return 'Rotor spinning up\u2026';
      if (c.grounded) return t ? 'Hold Up to lift off \u00b7 or step out' : 'Hold Space to lift off \u00b7 E to step out';
      return (t ? 'Up and Down' : 'Space up \u00b7 Shift down') + ' gently to land \u00b7 let go to hover';
    }
    var w = wing(c);
    if (c.mesh.userData.jet && c.grounded && c.speed < 1) {
      return (acrossRunway(c) ? 'Turn left onto the runway first \u00b7 ' : '') + (t ?
        'Power to go \u00b7 taxi with \u25c0 \u25b6 \u00b7 Up takes off' :
        'W power \u00b7 S brake \u00b7 A D turn \u00b7 Space up \u00b7 Shift down \u00b7 Z cockpit \u00b7 E out');
    }
    if (c.grounded && c.speed < 1) return t ? 'Power to go \u00b7 taxi with \u25c0 and \u25b6' : 'W for power \u00b7 taxi with A and D \u00b7 E to step out';
    if (c.grounded && c.speed < w.rotate - 3 && acrossRunway(c)) {
      return 'Turn left onto the runway now (' + (t ? '\u25c0' : 'A') + '), or ' + (t ? 'Slow' : 'S') + ' to stop';
    }
    if (c.grounded && c.speed < w.rotate - 3) return c.power > 0.9 ? 'Keep straight, gaining speed' :
      'Taxi south, turn left onto the runway, then full power';
    if (c.grounded) return t ? 'Hold Up to take off (or Slow to brake)' : 'Hold Space to take off (or S to cut power and brake)';
    if (c.speed < w.stall) return 'STALL \u00b7 push the nose down with ' + (t ? 'Down' : 'Shift') + ' and add power';
    if (c.mesh.userData.jet) {
      return 'Land: slow to ' + Math.round((w.stall + 10) * 3.6) + ' km/h with ' + (t ? 'Slow' : 'S') + ', then ' +
        (t ? 'Down' : 'Shift down') + ', wings level';
    }
    return 'Land: ease power, ' + (t ? 'Down' : 'Shift down') + ' gently, wings level';
  }

  function readout(c) {
    var p = c.mesh.position;
    /* standing on a car he goes as fast as it carries him */
    var pace = c.seated ? Math.hypot(Math.sin(c.yaw) * c.speed - c.driftX, Math.cos(c.yaw) * c.speed - c.driftZ) : Math.abs(c.speed);
    var text = Math.round(pace * 3.6) + ' km/h \u00b7 height ' +
      Math.round(Math.max(0, p.y - ground(p))) + ' m \u00b7 ' +
      (c.climb >= 0 ? '+' : '') + c.climb.toFixed(1) + ' m/s' +
      (c.kind === 'plane' ? ' \u00b7 power ' + Math.round(c.power * 100) + '%' : '');
    if (ui.values.textContent !== text) ui.values.textContent = text;
    var tip = hint(c), warn = warning(c);
    if (ui.warn.textContent !== warn) ui.warn.textContent = warn;
    ui.warn.hidden = !warn;
    if (ui.hint.textContent !== tip) ui.hint.textContent = tip;
    ui.out.hidden = !(c.grounded && Math.abs(c.speed) < 1);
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
      '@media (max-width:760px) and (hover:none), (max-width:760px) and (pointer:coarse) { #fly-read { bottom:128px } }';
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
    var out = el('button', 'fly-out', read, byTouch() ? 'Step out' : 'Step out \u00b7 E');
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
    pad('left', [['left', '\u25c0'], ['right', '\u25b6'], ['less', 'Slow'], ['more', 'Power']]);
    pad('right', [['up', 'Up'], ['down', 'Down']]);
    boardBtn.hidden = panel.hidden = true;
    ui = { board: { set textContent(t) { button.textContent = t; }, set hidden(h) { boardBtn.hidden = h; } },
      panel: panel, values: values, hint: tip, out: out, warn: alarm };
    list.forEach(function (c) {
      var ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.8, 28),
        new THREE.MeshBasicMaterial({ color: 0xffd23c, transparent: true, opacity: 0.9, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.raycast = function () {};
      ring.visible = false;
      RC.core.scene.add(ring);
      c.ring = ring;
    });
    window.addEventListener('keydown', function (e) {
      if (e.repeat || RC.app.getState() !== 'play') return;
      if (flying) {
        if (e.code === 'KeyE') stepOut();
        if (RC.data.inputMap.keys.camera.indexOf(e.code) !== -1) view = view === 'chase' ? 'cockpit' : 'chase';
      } else if (e.code === 'KeyE' && RC.lanAircraft && RC.lanAircraft.riding !== null) {
        RC.lanAircraft.leave();
      } else if (e.code === 'KeyE' && near()) {
        board();
      }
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
    /* a friend's wreck stays as long as he says (lan/aircraft.js) */
    list.forEach(function (c) { if (!c.remoteWreck) stand(c); });
  }

  return {
    crafts: function () { return list; },
    pose: pose, edge: edge, warning: warning, hint: hint, still: idle, wreck: wreck, stand: stand, watch: watch, look: look,
    kick: kick,
    active: function () { return !!flying; },
    update: update,
    ambient: ambient, destroy: crash, recover: recover, hurt: hurt,
    quiet: quiet, reset: reset, board: board,
    get craft() { return flying; }
  };
})();
