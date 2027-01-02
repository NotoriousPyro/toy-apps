/* Real Car — weapons: the pistol.
 *
 * RC.weapons = { equip(options?), update(dt), fire(x?, y?), state,
 *               ammoState(), addReserve(n), syncButton() }
 *
 * A semi-auto pistol for the on-foot player. equip() arms it (idempotent)
 * and discovers what it needs from the merged modules: the camera from
 * RC.camera.camera, the scene from RC.core.scene, the road-view canvas
 * from RC.core.renderer.domElement — all overridable through
 * equip({ camera, scene, canvas }). Call equip() after the core module
 * has initialized; app.js calls it when the player takes the pistol
 * and adds update(dt) to the frame loop.
 *
 * Firing: fire() raycasts from the camera — through the screen center
 * (crosshair aim), or through the optional NDC point (x, y in -1..1) —
 * and acts on the first thing the ray hits. Space fires through the
 * center; a click or tap on the road-view canvas fires through the
 * tapped point (a drag look-around does not fire: pointer travel over
 * 6 px or over 350 ms is treated as a drag). The key codes come from
 * RC.data.inputMap.keys.fire (pointer entries excluded) and are polled
 * as an edge from RC.core.input.keys inside update(dt), with a keydown
 * latch so a quick tap between two frames is not lost. equip() builds
 * the phone fire button from RC.data.inputMap.touch.fireButton (it
 * calls fire()); the shell keeps its visibility through syncButton().
 *
 * Aiming (on foot): holding the right mouse button (desktop; it captures
 * the mouse until it is let go, Escape also ends it) or tapping
 * the phone Aim button (toggle) raises an over-the-shoulder camera with
 * a center reticle (hud.js builds it, camera.js poses it). While aiming
 * every trigger fires through the reticle — fireInput routes to
 * fire(0, 0), the camera center ray — and the shot ray skips the
 * shooter's own figure (underOwnPlayer), which the camera looks through.
 *
 * Hit classification seam: a shootable object carries
 * userData.weaponTarget = 'car' | 'prop' | 'person' on itself or on one
 * of its ancestors (the pedestrian module tags its roots, this module
 * marks the cars below; never tag the player's own model). Untagged
 * geometry (walls, ground) stops the bullet without damage. A hit car
 * or prop gets a
 * spark decal at the impact point plus an impact sound. A hit person
 * tips over away from the shooter over 0.5 s — non-graphic, no wound
 * detail — once (userData.shotDown guards repeats), and an optional
 * userData.onShot(info) hook on the tagged root is called so the
 * pedestrian module can react (flee, despawn). The tagged root's origin
 * should sit at ground level so the fall pivots at the feet.
 *
 * Crimes: every shot and every confirmed person hit is reported to the
 * police module as an event. The shot describes the actual origin and
 * whether it struck a person. Dispatch checks who could see the shooter.
 * The separate personHarm event carries the victim type and nearby
 * witness counts for the serious assault rules, excluding the victim.
 *
 * Sound: the gunshot is the packed sample RC.assets.sounds.gunshot
 * (base64, MIME in RC.assets.soundTypes), decoded on the AudioContext
 * behind RC.synth.outputNode() and played through that master gain, so
 * the mute setting applies and everything stays silent before the
 * first unlock gesture. Decoding starts at equip() and retries inside
 * update(dt) until it succeeds; a shot fired before the sample is
 * ready is silent. The gunshot plays only inside fire() — exactly one
 * per shot, never on UI button taps (those keep their own click).
 * Impact sounds go through RC.audio.crash().
 *
 * Effects (muzzle flash, spark decals, falls) are advanced by
 * update(dt) and removed when done; at most 16 sparks live at once.
 * state exposes { equipped, shotsFired, lastHit, lastWitnesses,
 * soundReady } for diagnostics. fire() returns a diagnostic object
 * { fired, reason, hit, effect, witnesses, star }.
 *
 * Classic script, self-registers on window.RC. No THREE, WebAudio or
 * DOM object is created at top level — everything inside function
 * bodies, so script order never matters.
 *
 * Ammo (LIMITED,
 * GTA-style; data in RC.data.tuning.weapons.pistol): the
 * pistol carries a magazine plus a reserve. fire() spends one round
 * from the magazine; an empty magazine clicks (RC.audio.click) and
 * fires nothing. R (RC.data.inputMap.keys.reload) starts a reload that
 * moves rounds from reserve to magazine over reloadTime seconds;
 * firing during a reload is refused. World pickup spots (tuning
 * pickups) add pickupAmount to the reserve when the player drives or
 * walks within pickupRadius, and offer again after pickupRespawnSec;
 * the spots are small boxes built here because the world file is
 * outside this module. The counter inside the corner shop restocks the
 * reserve to its cap for the tuning price when the player stands at it on
 * foot and presses the
 * interact key (RC.data.inputMap.keys.interact) — never with an active
 * wanted level, never when the reserve is full, never when the wallet
 * cannot pay. The wallet lives in RC.save; RC.weapons.payFine()
 * deducts RC.data.police.bustedFine from it, or what it holds if that is
 * less, and returns { fine, paid }; app.js calls it once when an arrest
 * is complete. RC.weapons.ammoState() exposes { mag, magSize,
 * reserve, reserveCap, reloading, reloadRemaining } for the HUD, and
 * RC.weapons.addReserve(n) is the documented hook for dropped ammo
 * from armed people when the pedestrian module lands (fixed world
 * spots until then). On-foot collection reuses the same distance check
 * against the walking player's position when that module lands; today
 * the car position is the player position. After an arrest
 * RC.weapons.restock() loads the pistol and brings the reserve back up
 * to startReserve; a restart in the same session keeps the ammo as it
 * is, and a page reload restarts from startReserve.
 */
window.RC = window.RC || {};
RC.weapons = (function () {
  'use strict';

  var FIRE_INTERVAL_MS = 250;  /* min ms between shots */
  var SHELL_DAMAGE = 140, SHELL_BREACH = 1.8, SHELL_JOULES = 320000;
  var SHOT_DAMAGE = 12;         /* health points one pistol hit takes off a car */
  var FLASH_TIME = 0.09;       /* s the muzzle flash lives */
  var SPARK_TIME = 0.45;       /* s an impact spark fades */
  var SPARK_MAX = 16;          /* live sparks cap */
  var FALL_TIME = 0.5;         /* s a hit person tips over */
  var FALL_ANGLE = Math.PI / 2; /* rad, flat on the ground */
  var BLOOD_SPRAY_TIME = 0.5;  /* s the hit burst grows and fades */
  var BLOOD_SPLAT_TIME = 1.2;  /* s the hit mark lingers at the wound */
  var BLOOD_POOL_TIME = 30;    /* s a ground pool stays before fading */
  var BLOOD_MAX = 12;          /* live blood effects cap */
  var CLICK_MOVE_PX = 6;       /* pointer travel still counted as a click */
  var CLICK_TIME_MS = 350;     /* max press duration counted as a click */
  var MUZZLE = { x: 0.18, y: -0.12, z: -0.7 };  /* camera-local muzzle offset */

  var state = {
    equipped: false,
    aiming: false,        /* over-the-shoulder aim on foot; this module owns it */
    shotsFired: 0,
    lastHit: null,        /* 'car' | 'prop' | 'person' | null */
    lastWitnesses: 0,
    lastReport: null,     /* { event, payload } of the last crime report */
    soundReady: false
  };

  var camera = null;
  var scene = null;
  var canvas = null;
  var pointerBound = false;
  var ray = null;
  var lastFireAt = -1e9;
  var prevFireDown = false;
  var fireLatched = false;    /* keydown latch: presses between frames */
  var triggerAt = null;       /* automatic fire: a held mouse or Fire button */
  var fireHoldUntilRelease = false; /* a press that closed a card is not a shot */
  var downInfo = null;
  var aimHeld = false;      /* desktop: right mouse held on the road view */
  var aimToggle = false;    /* phone: #btn-aim tapped on */
  var aimBtn = null;
  var aimRect = null;
  var effects = [];
  var worldTagT = 0;       /* s until the next parked-car scan */
  var sparkMap = null;     /* one radial texture shared by all sparks */
  var flash = null;
  var gunBuffer = null;
  var gunContext = null;
  var gunDecoding = false;

  /* ---- ammo (limited, GTA-style; data in RC.data.tuning.weapons.pistol) ---- */
  var ammo = null;            /* { mag, reserve, reloading, reloadT } once equipped */
  var pickups = [];           /* runtime spot state, built at equip */
  var pickupsBuilt = false;
  var prevReloadDown = false;
  var prevInteractDown = false;
  var reloadLatched = false;
  var interactLatched = false;

  function nowMs() {
    return (typeof performance !== 'undefined' && performance.now)
      ? performance.now() : Date.now();
  }

  function discover(options) {
    options = options || {};
    camera = options.camera || (RC.camera && RC.camera.camera) || camera;
    scene = options.scene || (RC.core && RC.core.scene) || scene;
    canvas = options.canvas ||
      (RC.core && RC.core.renderer && RC.core.renderer.domElement) || canvas;
  }

  /* ---- hit classification ---- */

  function tagOf(obj) {
    var o = obj;
    while (o) {
      if (o.userData && o.userData.weaponTarget) {
        return { kind: o.userData.weaponTarget, root: o };
      }
      o = o.parent;
    }
    return null;
  }

  /* The shooter's own figure and shadow (tagged ownPlayer in
     player.js) never stop his bullet: the aim camera sits behind him,
     so the center ray passes through his body on the way to the
     target. */
  function underOwnPlayer(o) {
    while (o) {
      if (o.userData && o.userData.ownPlayer) return true;
      o = o.parent;
    }
    return false;
  }

  function eachPerson(fn) {
    if (!scene) return;
    scene.traverse(function (o) {
      if (o.userData && o.userData.weaponTarget === 'person') fn(o);
    });
  }

  /* The victim root never counts as a witness to their own shooting:
     skip it (and anything tagged under it) in the person walk. */
  function underRoot(o, root) {
    while (o) {
      if (o === root) return true;
      o = o.parent;
    }
    return false;
  }

  function countWitnesses(radius, origin, excludeRoot) {
    var n = 0;
    var p = new THREE.Vector3();
    eachPerson(function (o) {
      if (excludeRoot && underRoot(o, excludeRoot)) return;
      o.getWorldPosition(p);
      var dx = p.x - origin.x, dz = p.z - origin.z;
      if (Math.sqrt(dx * dx + dz * dz) <= radius) n++;
    });
    return n;
  }

  function countOfficersNear(radius, origin, excludeRoot) {
    var n = 0;
    var p = new THREE.Vector3();
    eachPerson(function (o) {
      if (excludeRoot && underRoot(o, excludeRoot)) return;
      if (!o.userData || o.userData.victimType !== 'officer') return;
      o.getWorldPosition(p);
      var dx = p.x - origin.x, dz = p.z - origin.z;
      if (Math.sqrt(dx * dx + dz * dz) <= radius) n++;
    });
    return n;
  }

  /* ---- car target marking ----
   * Only the pedestrian module tags its roots, so a shot at a car
   * stopped dead on untagged bodywork: no spark, no sound. Mark the
   * car roots here from the lists the other modules already expose —
   * moving traffic, the player's own car, the standing twins player.js
   * leaves when he takes a foreign car, the world group's parked cars
   * (the same position rule player.js uses to find them) and the
   * dealership's display cars. A taken car keeps its tag when it
   * leaves the world group. The walking player stands in no list, so
   * his own model is never tagged. */

  function markCar(root) {
    if (root && root.userData && !root.userData.weaponTarget) {
      root.userData.weaponTarget = 'car';
    }
  }

  function tagMovingCars() {
    var vehicles = (RC.traffic && RC.traffic.vehicles) || [];
    for (var i = 0; i < vehicles.length; i++) {
      if (vehicles[i]) markCar(vehicles[i].mesh);
    }
    if (RC.car) markCar(RC.car.mesh);
    if (!scene) return;
    var kids = scene.children;
    for (var k = 0; k < kids.length; k++) {
      if (kids[k].name === 'standing-car') markCar(kids[k]);
      else if (kids[k].userData && kids[k].userData.roadblock) {
        markCar(kids[k]);   /* police roadblock cruisers */
      }
    }
  }

  function tagWorldCars() {
    if (!scene || typeof scene.getObjectByName !== 'function') return;
    var world = scene.getObjectByName('world');
    if (!world) return;
    var entries = (RC.data && RC.data.parkedCars) || [];
    var kids = world.children;
    for (var i = 0; i < kids.length; i++) {
      var o = kids[i];
      if (o.name && o.name.indexOf('dealership-stock-') === 0) {
        markCar(o);
        continue;
      }
      if (!o.children.length) continue;
      for (var e = 0; e < entries.length; e++) {
        var en = entries[e];
        if (en && typeof en.x === 'number' &&
            Math.abs(o.position.x - en.x) < 0.75 &&
            Math.abs(o.position.z - en.z) < 0.75) {
          markCar(o);
          break;
        }
      }
    }
  }

  /* ---- crime reporting ---- */

  function trigger(event) {
    var data = RC.data && RC.data.police;
    var list = data && data.triggers;
    if (!list) return null;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].event === event) return list[i];
    }
    return null;
  }

  function witnessRadius() {
    var t = trigger('shooting');
    var th = (t && t.threshold) || {};
    return th.witnessRadiusM || 25;
  }

  function contextPayload(origin, victimRoot) {
    var radius = witnessRadius();
    var count = countWitnesses(radius, origin, victimRoot);
    var officers = countOfficersNear(radius, origin, victimRoot);
    var victim = null;
    if (victimRoot) {
      victim = (victimRoot.userData && victimRoot.userData.victimType) || 'pedestrian';
    }
    return {
      victim: victim,
      witnessesNear: count > 0,
      witnessCount: count,
      policeNear: officers > 0,
      x: Math.round(origin.x * 100) / 100,
      y: origin.y,
      z: Math.round(origin.z * 100) / 100
    };
  }

  function reportEvent(event, payload) {
    state.lastReport = { event: event, payload: payload };
    return !!(RC.police && RC.police.report(event, payload));
  }

  function reportShooting(origin, victimRoot) {
    if (!trigger('shooting')) return { witnesses: 0, star: false };
    var previous = RC.crimeReports.latest;
    var reported = reportEvent('shooting', {
      victim: victimRoot ? victimRoot.userData.victimType || 'pedestrian' : null,
      x: origin.x, y: origin.y, z: origin.z
    });
    var evidence = RC.crimeReports.latest;
    state.lastWitnesses = evidence && evidence !== previous && evidence.seat ? 1 : 0;
    return { witnesses: state.lastWitnesses, star: reported };
  }

  function reportPersonHarm(root, origin) {
    if (!trigger('personHarm')) return false;
    var payload = contextPayload(origin, root);
    return reportEvent('personHarm', payload);
  }

  /* ---- sound ---- */

  function audioOut() {
    var s = RC.synth;
    if (!s || typeof s.outputNode !== 'function') return null;
    var master = s.outputNode();
    if (!master || !master.context) return null;
    return { ctx: master.context, master: master };
  }

  function base64Buffer(b64) {
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  function decodeGunshot() {
    var out = audioOut();
    var packed = RC.assets && RC.assets.sounds && RC.assets.sounds.gunshot;
    if (!out || !packed || gunBuffer || gunDecoding) return;
    if (typeof atob !== 'function' || !out.ctx.decodeAudioData) return;
    gunDecoding = true;
    gunContext = out.ctx;
    var done = function (buf) {
      gunDecoding = false;
      if (buf && gunContext === out.ctx) {
        gunBuffer = buf;
        state.soundReady = true;
      }
    };
    var fail = function () { gunDecoding = false; };
    try {
      var p = out.ctx.decodeAudioData(base64Buffer(packed), done, fail);
      if (p && typeof p.then === 'function') p.then(done, fail);
    } catch (e) { fail(); }
  }

  /* Arrest shots never enter the player's ammo or crime reporting path.
     Probe once as the officer approaches and again from the raised pistol. */
  /* A cover decision casts several rays in one neighbourhood. Share
     their broad phase, never the hit result. Include the entire corridor
     between the threat and every possible step within reach. */
  function coverCandidates(from, threat, reach) {
    var solids = [], seen = new Set();
    var x = (from.x + threat.x) / 2, z = (from.z + threat.z) / 2;
    var radius = Math.hypot(from.x - x, from.z - z) + reach;
    function add(root) {
      if (!root || seen.has(root) || !root.visible || !root.parent) return;
      seen.add(root);
      root.updateWorldMatrix(true, true);
      root.traverseVisible(function (o) {
        if (o.isMesh && !o.userData.weaponEffect && !underOwnPlayer(o) &&
            !/^parked-car-/.test(o.name)) solids.push(o);
      });
    }
    function vehicle(v) {
      if (!v.mesh) return;
      var pos = v.mesh.position;
      if (Math.hypot(pos.x - x, pos.z - z) <= radius + 7) add(v.mesh);
    }
    // A long sight line spans several blocks. Skip the buildings off
    // either side before updating or traversing any of their meshes.
    var dx = threat.x - from.x, dz = threat.z - from.z;
    var length = Math.hypot(dx, dz);
    RC.car.solidsNear(x, z, radius).forEach(function (o) {
      if (Math.abs((o.x - x) * dz - (o.z - z) * dx) >
          length * (reach + Math.hypot(o.hx, o.hz))) return;
      add(o.obj);
    });
    if (RC.homes.active) add(RC.homes.active.inside);
    if (RC.hospitalFloors && RC.hospitalFloors.group) add(RC.hospitalFloors.group);
    add(RC.car.mesh);
    if (RC.player.state.car) add(RC.player.state.car.mesh);
    RC.player.props.forEach(vehicle);
    RC.traffic.vehicles.forEach(vehicle);
    RC.traffic.wrecks.forEach(vehicle);
    RC.police.roadblocks.forEach(vehicle);
    return solids;
  }

  /* true while a bullet is traced rather than a line of sight: it goes
     through timber and leaves */
  var flyingBullet = false;

  function bulletHit(origin, aim, shooter, stray, includePeople) {
    flyingBullet = true;
    var hit = policeCover(origin, aim, shooter, stray, includePeople);
    flyingBullet = false;
    return hit;
  }

  function policeCover(origin, aim, shooter, stray, includePeople, candidates) {
    var dir = aim.clone().sub(origin);
    var raycast = new THREE.Raycaster(origin, dir.clone().normalize(), 0, stray ? 40 : dir.length());
    var solids = candidates || [];
    if (!candidates) {
      scene.updateMatrixWorld(true);
      // A crowded aim camera can hide the skin. It cannot hide the
      // player from a shot, or turn the pistol or shadow into a limb.
      var body = includePeople && onFootState() && RC.player.body;
      if (body) solids.push(body.rig.body);
      scene.traverseVisible(function (o) {
        if (o.isMesh && !o.userData.weaponEffect && !underOwnPlayer(o) &&
            !underRoot(o, shooter) && !/^parked-car-/.test(o.name)) solids.push(o);
      });
    }
    /* A passer-by or a mission light must not stop the officer's
       approach or produce an impact spark. Check only ray hits. */
    return raycast.intersectObjects(solids, false).find(function (hit) {
      var obj = hit.object, tag = tagOf(obj);
      if (candidates && underRoot(obj, shooter)) return false;
      if (flyingBullet && obj.userData.softCover) return false;
      if (!includePeople && tag && tag.kind === 'person') return false;
      if (/^marker-/.test(obj.name)) return false;
      var mat = Array.isArray(obj.material) ? obj.material[hit.face.materialIndex] : obj.material;
      return !(mat && mat.transparent && !mat.depthWrite);
    });
  }

  /* One confirmed hit on a body, resolved once by the shared wound rules.
     Whoever is shot keeps the state; userData.onWound(report) on the tagged
     root hears each hit: { wound, outcome, state }. The player's state is
     RC.player.state.wounds and starts afresh once his health is full. */
  /* which part of him a bullet from origin struck, and how squarely */
  function woundSpot(root, origin, hit) {
    var dir = hit.point.clone().sub(origin).normalize(), direct = 1;
    if (hit.face) {
      direct = Math.abs(hit.face.normal.clone().transformDirection(hit.object.matrixWorld).dot(dir));
    }
    var at = RC.wounds.locate(root, hit.point, dir);
    var armoured = !!(hit.object && hit.object.userData.armour === at.part);
    return { part: at.part, side: at.side, joint: at.joint, direct: direct, armoured: armoured, dir: dir };
  }

  function wound(who, root, origin, hit, power) {
    var spot = woundSpot(root, origin, hit);
    var result = RC.wounds.resolve(who.wounds, {
      part: spot.part, side: spot.side, direct: spot.direct, power: power, armoured: spot.armoured
    });
    return { wound: result, outcome: who.wounds.outcome, state: who.wounds, joint: spot.joint, dir: spot.dir };
  }

  /* A passer-by or officer. A root used again after getting up starts unhurt. */
  function personWounds(root) {
    var data = root.userData;
    if (!data.wounds || data.woundsFell && !data.shotDown) {
      data.wounds = RC.wounds.create();
      data.woundsFell = false;
    }
    return data;
  }

  function woundPerson(root, origin, hit, power) {
    var data = personWounds(root);
    return shown(root, wound(data, root, origin, hit, power));
  }

  function shown(root, report) {
    var data = root.userData;
    if (RC.woundPoses) RC.woundPoses.watch(root);
    if (typeof data.onWound === 'function') data.onWound(report);
    return report;
  }

  function playerWounds() {
    var state = RC.player.state;
    if (!state.wounds || RC.satnavHealth && RC.satnavHealth.value >= 100) {
      state.wounds = RC.wounds.create();
    }
    return state.wounds;
  }

  function playerShotHarm(origin, hit) {
    if (RC.cheats && RC.cheats.invincible) return;
    playerWounds();
    return applyShot(wound(RC.player.state, RC.player.body.figure, origin, hit, 1), hit.point);
  }

  /* the wound is on him: what it does to him */
  function applyShot(report, point) {
    var part = report.wound.part === 'heart' ? 'torso' : report.wound.part;
    if (report.wound.side) part += report.wound.side;
    var severity = report.wound.severity;
    var fall = report.outcome === 'dead' ? null :
      RC.player.injure(part, report.dir.x, report.dir.z, severity);
    /* the wound's own harm, once; a fatal one takes all that is left */
    applyPlayerHarm(severity, fall, point, report.dir, report.joint,
      report.outcome === 'dead' ? 100 : report.wound.harm);
    return report;
  }

  /* a shotgun pellet against a pistol bullet, and a sniper's */
  function pelletPower(long) {
    return !long ? 1 : long.pellets > 1 ? 0.4 : long.damage >= 40 ? 1.6 : 1;
  }

  function crewShot(origin, aim, shooter, target) {
    var wander = RC.npcWounds ? RC.npcWounds.sway(shooter) : 0;
    if (wander) {
      aim = aim.clone();
      aim.x += (Math.random() * 2 - 1) * wander;
      aim.y += (Math.random() * 2 - 1) * wander;
      aim.z += (Math.random() * 2 - 1) * wander;
    }
    var hit = bulletHit(origin, aim, shooter, false, true);
    if (!hit) return false;
    var player = target === RC.player;
    var car = player && RC.player.state.mode === 'driving' && RC.player.state.car;
    if (car ? !underRoot(hit.object, car.mesh) :
        player ? !underOwnPlayer(hit.object) : !underRoot(hit.object, target)) return false;

    playGunshot();
    RC.crewThreats.record(shooter, origin, hit.point, car ? null : target);
    if (car) {
      RC.car.health.damage(car.mesh, SHOT_DAMAGE, null, hit.point);
      var normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
      spawnSpark(hit.point, normal);
      playImpact();
    } else if (player) {
      playerShotHarm(origin, hit);
    } else {
      if (!hostDecides(target)) RC.npcWounds.strike(target, woundPerson(target, origin, hit, 1));
      spawnBlood(hit.point, target, hit.point.clone().sub(origin).normalize());
    }
    return true;
  }

  // Sample the posed body, sharing one nearby mesh list across all rays.
  function exposed(origin, shooter) {
    var pose = RC.player.crouch(), rig = RC.player.body.rig;
    var chest = pose.chest(new THREE.Vector3());
    var solids = coverCandidates(origin, chest, 2);
    var points = [chest, pose.head(new THREE.Vector3()),
      rig.armR.getWorldPosition(new THREE.Vector3()), rig.armL.getWorldPosition(new THREE.Vector3()),
      rig.kneeR.getWorldPosition(new THREE.Vector3()), rig.kneeL.getWorldPosition(new THREE.Vector3())];
    return points.find(function (point) {
      return !policeCover(origin, point, shooter, false, false, solids);
    });
  }

  function policeShot(origin, subject, shooter, exposedPoint) {
    playGunshot();
    tagMovingCars();
    tagWorldCars();
    var aim = subject.clone();
    if (exposedPoint) aim.copy(exposedPoint);
    else aim.y += 1.05;
    var side = new THREE.Vector3(aim.z - origin.z, 0, origin.x - aim.x);
    var spread = Math.max(0.39, side.length() * 0.12) + (RC.npcWounds ? RC.npcWounds.sway(shooter) : 0);
    var drift = (Math.random() * 2 - 1) * spread;
    var point = aim.clone().addScaledVector(side.normalize(), drift);
    var foot = onFootState();
    if (foot) {
      // One line from the muzzle, including elevated rooms and low poses.
      var body = RC.player.body;
      if (body && !exposedPoint) point.y = body.rig.spine.getWorldPosition(new THREE.Vector3()).y + 0.24;
      point.y += (Math.random() - 0.5) * 1.55;
    }
    var hit = bulletHit(origin, point, shooter, !!foot || Math.abs(drift) > 0.26, !!foot);
    var struck = hit && underOwnPlayer(hit.object);
    if (RC.crewThreats) {
      if (!hit) point.sub(origin).setLength(40).add(origin);
      RC.crewThreats.record(shooter, origin, hit ? hit.point : point, struck ? RC.player : null);
    }
    if (struck) {
      playerShotHarm(origin, hit);
      return true;
    }
    if (!hit) return false;
    var tag = tagOf(hit.object);
    if (tag && tag.kind === 'car') RC.car.health.damage(tag.root, SHOT_DAMAGE, null, hit.point);
    var normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
    spawnSpark(hit.point, normal);
    playImpact();
    return false;
  }

  /* rate and loud: the other guns speak the same sample higher or lower */
  function playGunshot(rate, loud) {
    var out = audioOut();
    if (!out) return;
    if (!gunBuffer || gunContext !== out.ctx) { decodeGunshot(); return; }
    if (out.ctx.state === 'suspended' && out.ctx.resume) out.ctx.resume();
    var src = out.ctx.createBufferSource();
    src.buffer = gunBuffer;
    var to = out.master;      /* through the synth master: mute applies */
    if (rate) {
      src.playbackRate.value = rate;
      to = out.ctx.createGain();
      to.gain.value = loud;
      to.connect(out.master);
    }
    src.connect(to);
    src.start(0);
  }

  function playImpact() {
    if (RC.audio && typeof RC.audio.crash === 'function') RC.audio.crash(0.35);
  }

  /* ---- effects ---- */

  function onFootState() {
    var ps = RC.player && RC.player.state;
    return ps && ps.mode === 'foot' && ps.pos ? ps : null;
  }

  /* Where the gun is: in front of the walking player, or at the car's
     front while driving. Centered on the aim line, so a shot flies
     straight at whatever stands directly ahead. */
  function gunPose() {
    var foot = onFootState();
    var st = foot || (RC.car && RC.car.state);
    if (!st || !st.pos) return null;
    var h = st.heading || 0;
    var f = new THREE.Vector3(-Math.sin(h), 0, -Math.cos(h));
    if (foot && RC.player.crouch().active) {
      return { dir: f, pos: RC.player.crouch().muzzle(new THREE.Vector3()) };
    }
    var ahead = foot ? 0.6 : 2.5;
    return { dir: f, pos: new THREE.Vector3(
      st.pos.x + f.x * ahead,
      (st.pos.y || 0) + (foot ? 1.25 : 1.0),
      st.pos.z + f.z * ahead) };
  }

  function flashTexture() {
    var c = document.createElement('canvas');
    c.width = c.height = 64;
    var g = c.getContext('2d');
    var d = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    d.addColorStop(0, 'rgba(255,250,225,1)');
    d.addColorStop(0.3, 'rgba(255,214,120,0.8)');
    d.addColorStop(1, 'rgba(255,150,40,0)');
    g.fillStyle = d;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }

  /* Made once and kept: every impact spark shares this one radial
     texture, so a burst of sparks never allocates or leaks canvases. */
  function sparkTexture() {
    if (!sparkMap) sparkMap = flashTexture();
    return sparkMap;
  }

  function ensureFlash() {
    if (flash || !scene || !camera) return flash;
    var mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.5, 0.5),
      new THREE.MeshBasicMaterial({
        map: flashTexture(), transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false
      })
    );
    mesh.visible = false;
    mesh.userData.weaponEffect = true;  /* never blocks the shot ray */
    var light = new THREE.PointLight(0xffd9a0, 0, 6);
    scene.add(mesh);
    scene.add(light);
    flash = { mesh: mesh, light: light, t: 0, unseen: false };
    return flash;
  }

  function triggerFlash() {
    var f = ensureFlash();
    if (!f) return;
    var held = RC.driveBy && RC.driveBy.gun() || RC.player && RC.player.heldPistol;
    if (f.held !== held) {
      /* a put-away gun must not keep a sprite ready to reappear */
      if (f.held && f.held.userData.flash) {
        f.held.userData.flash.visible = false;
        f.held.userData.flash.material.opacity = 0;
      }
      f.unseen = false;
    }
    f.held = held;
    f.mesh.visible = !held;
    if (held) {
      held.userData.flash.material.opacity = 1;
      held.userData.flash.visible = true;
      held.userData.muzzle.getWorldPosition(f.light.position);
    } else {
      var gun = gunPose();
      var p = gun ? gun.pos : camera.localToWorld(new THREE.Vector3(MUZZLE.x, MUZZLE.y, MUZZLE.z));
      f.mesh.position.copy(p);
      f.mesh.lookAt(camera.position);
      f.mesh.material.opacity = 0.95;
      f.light.position.copy(p);
    }
    f.light.intensity = 2.2;
    f.unseen = true;
    f.t = FLASH_TIME;
  }

  function spawnSpark(point, normal) {
    if (!scene) return;
    var mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.3, 0.3),
      new THREE.MeshBasicMaterial({
        color: 0xffb347, map: sparkTexture(), transparent: true,
        opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false
      })
    );
    mesh.userData.weaponEffect = true;
    mesh.position.copy(point).addScaledVector(normal, 0.02);
    mesh.lookAt(point.clone().add(normal));
    scene.add(mesh);
    effects.push({ kind: 'spark', mesh: mesh, t: SPARK_TIME, dur: SPARK_TIME });
    while (effects.length > SPARK_MAX) {
      var e = effects.shift();
      if (e.kind === 'spark' && scene) {
        scene.remove(e.mesh);
        e.mesh.geometry.dispose();
        e.mesh.material.dispose();
      }
    }
  }

  function startFall(root, dir, report) {
    if (!root || root.userData.shotDown) return false;
    root.userData.shotDown = true;
    root.userData.woundsFell = true;
    var axis = new THREE.Vector3(0, 1, 0).cross(
      new THREE.Vector3(dir.x, 0, dir.z));
    if (axis.lengthSq() < 1e-6) axis.set(1, 0, 0);
    axis.normalize();  /* top of the body tips along +dir, away from the shot */
    effects.push({
      kind: 'fall', root: root, axis: axis,
      t: FALL_TIME, dur: FALL_TIME, angle: 0, applied: 0
    });
    if (typeof root.userData.onShot === 'function') {
      try {
        root.userData.onShot({ x: dir.x, z: dir.z, wound: report });
      } catch (e) { /* a broken hook never blocks the shot */ }
    }
    return true;
  }

  /* one crime and one casualty a person, however often he is hit */
  function reportOnce(root, origin) {
    if (root.userData.harmReported) return false;
    root.userData.harmReported = true;
    return reportPersonHarm(root, origin);
  }

  /* What is seen where another player's bullet struck (lan/arms.js). */
  function impact(point, normal, flesh, car) {
    if (!scene) discover();
    if (flesh) spawnBlood(point, null, normal.clone().negate());
    else if (car && RC.impactSpark) RC.impactSpark.spawn(point, normal);
    else spawnSpark(point, normal);
  }

  /* A wound the LAN host has rolled for this player (lan/wounds.js). */
  function shot(taken, outcome, dir, at) {
    if (RC.cheats && RC.cheats.invincible) return;
    if (!scene) discover();
    var state = playerWounds();
    RC.wounds.add(state, taken, outcome);
    applyShot({ wound: taken, outcome: state.outcome, state: state, joint: null,
      dir: new THREE.Vector3(dir.x, 0, dir.z) }, new THREE.Vector3(at.x, at.y, at.z));
  }

  /* host: a friend's shot at a guard, as the friend saw it strike */
  function strikeAt(root, spec, dir) {
    if (!scene) discover();
    var data = personWounds(root);
    var result = RC.wounds.resolve(data.wounds, spec);
    var way = new THREE.Vector3(dir.x, dir.y || 0, dir.z);
    RC.npcWounds.strike(root, shown(root,
      { wound: result, outcome: data.wounds.outcome, state: data.wounds, joint: null, dir: way }));
  }

  /* a fall somebody else's shot caused: nothing is rolled here */
  function drop(root, dir, at) {
    if (!scene) discover();
    startFall(root, dir, null);
    spawnBlood(new THREE.Vector3(at.x, at.y, at.z), root, dir);
  }

  /* What a LAN game does with a gun on this machine (lan/combat.js). */
  function knock(root, dir, at, power) {
    if (!scene) discover();
    var point = new THREE.Vector3(at.x, at.y, at.z);
    var origin = point.clone().sub(new THREE.Vector3(dir.x, dir.y || 0, dir.z));
    RC.npcWounds.strike(root, woundPerson(root, origin, { point: point, object: root }, power || 1));
    spawnBlood(point, root, dir);
  }

  /* On a LAN guest the passers-by are the host's: he says what a hit does. */
  function hostDecides(root) {
    return root.userData.walkerId !== undefined && !!RC.lanPopulation && RC.lanPopulation.guest();
  }
  function heard(at) {
    var ps = RC.player.state, me = ps.mode === 'foot' ? ps.pos : RC.car.state.pos;
    var far = Math.hypot(at.x - me.x, at.z - me.z);
    if (far < 150) playGunshot(1, Math.max(0.1, 1 - far / 150));
  }
  function wounded(amount, dir) {
    if (RC.cheats && RC.cheats.invincible) return;
    if (!scene) discover();
    applyPlayerHarm(Math.min(1, amount / 25), null, null, new THREE.Vector3(dir.x, 0, dir.z), null, amount);
  }

  /* Graphical harm for a person hit, GTA-like: a small
   * burst at the impact point, a hit mark that lingers a moment, and a
   * pool on the walking surface under the victim. All three reuse the
   * shared blood assets; visuals only - the fall, the flee wave and the
   * crime reports are unchanged. Every effect is scene-level and disposed
   * on expiry, so nothing leaks into the pedestrian module. */
  /* Blast harm to the player (blast-effects.js): full at the blast
     centre, none at or beyond its reach. The style follows the
     approved harm language — the damage vignette edge (car-firefx
     flash) and the crash voice always, plus blood at the wound when
     the player is on foot and his figure is visible; inside the car
     the edge and the voice carry it. */
  /* thrown: where knockDown lays him, when a blast took him off his feet */
  function applyPlayerHarm(intensity, thrown, wound, direction, joint, amount) {
    if (RC.carFirefx && typeof RC.carFirefx.playerBlastFlash === 'function') {
      RC.carFirefx.playerBlastFlash(intensity);
    }
    if (RC.audio && typeof RC.audio.crash === 'function') {
      try { RC.audio.crash(0.4 + 0.6 * intensity); } catch (e) {}
    }
    var ps = RC.player && RC.player.state;
    /* a wound is a shot, the rest a blast; a car's body takes most of one */
    if (RC.satnavHealth) {
      /* in a tank the armour takes all but the jolt */
      RC.satnavHealth.hurt(amount || intensity * (wound ? 25 : ps && ps.mode === 'driving' ? 35 :
        ps && ps.mode === 'tank' ? 12 : 110));
    }
    if (!ps || ps.mode !== 'foot' || !ps.pos || !scene) return;
    /* On foot the figure is visible: blood at the wound, spray and a
       ground pool, the same effect kinds person hits use. */
    function groundY(x, z) {
      return RC.car && typeof RC.car.groundHeight === 'function' ?
        RC.car.groundHeight(x, z) : ps.pos.y;
    }
    var at = wound || new THREE.Vector3(ps.pos.x, groundY(ps.pos.x, ps.pos.z) + 1.27, ps.pos.z);
    spawnBlood(at, null, direction || new THREE.Vector3(0, 0, 1));
    var root = joint || thrown && thrown.figure;
    if (RC.bloodSplat && typeof RC.bloodSplat.create === 'function') {
      var splat = RC.bloodSplat.create();
      splat.position.copy(at);
      splat.scale.setScalar(0.2 + 0.14 * intensity);
      scene.add(splat);
      effects.push({
        kind: 'bloodSplat', mesh: splat,
        root: root, local: root && root.worldToLocal(at.clone()),
        t: BLOOD_SPLAT_TIME, dur: BLOOD_SPLAT_TIME
      });
    }
    if ((!wound || thrown) && RC.bloodPool && typeof RC.bloodPool.texture === 'function') {
      var poolAt = thrown || ps.pos;
      var pool = new THREE.Mesh(
        new THREE.CircleGeometry(0.55, 20),
        new THREE.MeshLambertMaterial({
          map: RC.bloodPool.texture(), color: 0xaaaaaa, transparent: true,
          opacity: 0, depthWrite: false,
          polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2
        })
      );
      pool.name = 'blood-pool';
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(poolAt.x, groundY(poolAt.x, poolAt.z) + 0.035, poolAt.z);
      pool.userData.weaponEffect = true;
      pool.raycast = function () {};
      scene.add(pool);
      effects.push({
        kind: 'bloodPool', mesh: pool,
        /* under a thrown body only once it has landed */
        t: BLOOD_POOL_TIME + (thrown ? 0.6 : 0), dur: BLOOD_POOL_TIME
      });
    }
  }

  function playerBlastHarm(distance, centre, reach) {
    if (RC.cheats && RC.cheats.invincible) return;
    if (!(distance >= 0) || distance >= reach) return;
    var force = 1 - distance / reach;
    var from = onFootState() && centre;
    applyPlayerHarm(force, from && RC.player.knockDown(
      RC.player.state.pos.x - from.x, RC.player.state.pos.z - from.z, force));
  }


  function spawnBlood(point, root, dir) {
    if (!scene) return;
    if (RC.bloodSpray && typeof RC.bloodSpray.texture === 'function') {
      var spray = new THREE.Sprite(new THREE.SpriteMaterial({
        map: RC.bloodSpray.texture(), transparent: true, depthWrite: false,
        toneMapped: false
      }));
      spray.name = 'blood-spray';
      spray.position.copy(point);
      spray.scale.setScalar(0.3);
      spray.userData.weaponEffect = true;
      spray.raycast = function () {};
      /* a sprite takes no light: darken it with the day, as blood-splat does */
      spray.onBeforeRender = function () {
        var day = RC.daycycle && RC.daycycle.phase;
        if (!day) return;
        var night = (day.from === 'night' ? 1 - day.blend : 0) +
          (day.to === 'night' ? day.blend : 0);
        this.material.color.setScalar(1 - 0.8 * Math.min(1, night));
      };
      scene.add(spray);
      effects.push({
        kind: 'bloodSpray', mesh: spray,
        t: BLOOD_SPRAY_TIME, dur: BLOOD_SPRAY_TIME
      });
    }
    if (root && RC.bloodSplat && typeof RC.bloodSplat.create === 'function') {
      var splat = RC.bloodSplat.create();
      /* ride the wound: kept in the victim's local space so the mark tips
         over with the body instead of hanging in the air */
      var world = point.clone().addScaledVector(dir, -0.05);
      root.updateMatrixWorld();
      var local = root.worldToLocal(world);
      splat.position.copy(world);
      splat.scale.setScalar(0.34);
      scene.add(splat);
      effects.push({
        kind: 'bloodSplat', mesh: splat, root: root, local: local,
        t: BLOOD_SPLAT_TIME, dur: BLOOD_SPLAT_TIME
      });
    }
    if (root && RC.bloodPool && typeof RC.bloodPool.texture === 'function') {
      var dl = Math.sqrt(dir.x * dir.x + dir.z * dir.z) || 1;
      var pool = new THREE.Mesh(
        new THREE.PlaneGeometry(1.1, 1.1),
        new THREE.MeshLambertMaterial({
          map: RC.bloodPool.texture(), color: 0xaaaaaa, transparent: true,
          opacity: 0, depthWrite: false,
          polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2
        })
      );
      pool.name = 'blood-pool';
      pool.rotation.x = -Math.PI / 2;
      /* under the fallen body, which tips away from the shot */
      pool.position.set(
        root.position.x + dir.x / dl * 1.05,
        root.position.y + 0.04,
        root.position.z + dir.z / dl * 1.05
      );
      pool.userData.weaponEffect = true;
      pool.raycast = function () {};
      scene.add(pool);
      effects.push({
        kind: 'bloodPool', mesh: pool,
        t: BLOOD_POOL_TIME, dur: BLOOD_POOL_TIME
      });
    }
    /* cap live blood effects, oldest first */
    var live = 0, i, e;
    for (i = 0; i < effects.length; i++) {
      e = effects[i];
      if (e.kind === 'bloodSpray' || e.kind === 'bloodSplat' ||
          e.kind === 'bloodPool') live++;
    }
    while (live > BLOOD_MAX) {
      for (i = 0; i < effects.length; i++) {
        e = effects[i];
        if (e.kind !== 'bloodSpray' && e.kind !== 'bloodSplat' &&
            e.kind !== 'bloodPool') continue;
        scene.remove(e.mesh);
        if (e.kind === 'bloodPool') e.mesh.geometry.dispose();
        /* sprite geometry is shared by every sprite - never dispose it */
        e.mesh.material.dispose();
        effects.splice(i, 1);
        live--;
        break;
      }
    }
  }

  /* ---- input ---- */

  function fireCodes() {
    var map = RC.data && RC.data.inputMap;
    var keys = (map && map.keys && map.keys.fire) || ['Space'];
    var out = [];
    for (var i = 0; i < keys.length; i++) {
      if (keys[i] === 'PointerClick' || keys[i] === 'PointerDrag') continue;
      out.push(keys[i]);
    }
    return out;
  }

  function fireKeyDown() {
    var input = RC.core && RC.core.input;
    if (!input || !input.keys) return false;
    var codes = fireCodes();
    for (var i = 0; i < codes.length; i++) {
      if (input.keys[codes[i]]) return true;
    }
    return false;
  }

  /* May he aim now: on foot and up, pistol in hand, playing, no card up. */
  function struggling() {
    return RC.struggleControls && RC.struggleControls.active;
  }

  var combat = RC.combatInput, lastFoot, lastAllowed, lastDisarmed = false;
  function canAct() { return combat.available() && !cardUp(); }

  // A press spanning either end of a grip must never become a shot.
  var paused = false;
  function clearActions(keepAim) {
    combat.clear();
    state.aiming = false;
    reloadLatched = false;
    prevReloadDown = actionDown('reload');
    downInfo = null;
    triggerAt = null;
    fireLatched = false;
    fireHoldUntilRelease = fireKeyDown();
    if (!keepAim) aimHeld = aimToggle = false;
  }

  /* keepAim: the wheel opens over a held aim, which keeps the mouse */
  function cancelFire(keepAim) {
    clearActions(keepAim === true);
    syncButton();
  }

  function canAim() {
    return state.equipped && !combat.unarmed && RC.player.state.mode === 'foot' && canAct();
  }

  /* The held aim captures the mouse, so that no screen edge stops the
     turn; camera.js reads its movement. Where the browser refuses, the
     aim still turns by dragging. */
  var lockAsked = false;       /* asked for during this hold: ask only once */
  var lockLeaving = false;     /* we gave the mouse back, not the Escape key */

  function mouseLocked() { return !!canvas && document.pointerLockElement === canvas; }

  function syncAimLock() {
    if (!canvas || !canvas.requestPointerLock) return;
    if (aimHeld && canAim()) {
      if (lockAsked) return;
      lockAsked = true;
      /* The camera may already have requested capture on pointerdown. */
      if (mouseLocked() || (RC.camera && RC.camera.keepsMouse())) return;
      try {
        var asked = canvas.requestPointerLock();
        if (asked && asked.catch) asked.catch(function () {});
      } catch (e) { /* refused: dragging still aims */ }
      return;
    }
    lockAsked = false;
    /* on foot the view may hold the mouse for looking around: leave it */
    if (mouseLocked() && !(RC.camera && RC.camera.keepsMouse && RC.camera.keepsMouse())) {
      lockLeaving = true;
      document.exitPointerLock();
    }
  }

  function onLockChange() {
    if (mouseLocked()) {
      syncAimLock();             /* let go before the browser agreed */
    } else if (lockLeaving) {
      lockLeaving = false;
      lockAsked = false;         /* aimed again meanwhile: ask again */
      syncAimLock();
    } else {
      if (!paused) aimHeld = false;  /* Escape: the player wants out */
      lockAsked = false;
    }
  }

  function bindPointer() {
    if (pointerBound || !canvas || !canvas.addEventListener) return;
    pointerBound = true;
    /* Mouse buttons arrive as bitmask transitions, not always as
       down/up: with one button held the browser reports the second one
       as a pointermove. Track the buttons bitmask on every pointer
       event and act on the edges, so a left click while the right
       button aims still shoots, and letting go of the right button
       first still ends the aim. Presses count only from the road view
       (e.target === canvas, so HUD buttons never shoot); releases count
       from anywhere. The click still fires on release with the old
       travel/time discrimination, so dragging to adjust the aim does
       not shoot. */
    var prevButtons = 0;
    function buttonEdges(e) {
      /* A pedal or stick finger never releases a tap on the scene. */
      if (e.pointerType === 'touch' && (e.target !== canvas ||
          (downInfo && e.pointerId !== downInfo.id))) return;
      var buttons = e.buttons || 0;
      /* this event means that none was down before */
      if (e.type === 'pointerdown') prevButtons = 0;
      var pressed = buttons & ~prevButtons;
      var released = prevButtons & ~buttons;
      prevButtons = buttons;
      if (!canAct() || (e.type === 'pointermove' && pressed === buttons)) pressed = 0;
      if ((pressed & 2) && e.target === canvas) { aimHeld = true; downInfo = null; }
      if (released & 2) aimHeld = false;
      if ((pressed | released) & 2) syncAimLock();
      if ((pressed & 1) && e.target === canvas &&
          !(RC.camera && RC.camera.takingPress && RC.camera.takingPress())) {
        downInfo = { id: e.pointerId, x: e.clientX, y: e.clientY, t: nowMs() };
        /* automatic fire goes while the mouse button is down, not on release */
        var long = longGun(), box = canvas.getBoundingClientRect();
        if (long && long.auto && e.pointerType === 'mouse' && box.width && !cardUp()) {
          downInfo = null;
          triggerAt = mouseLocked() ? { x: 0, y: 0 } : {
            x: (e.clientX - box.left) / box.width * 2 - 1,
            y: -((e.clientY - box.top) / box.height) * 2 + 1 };
          fireInput(triggerAt.x, triggerAt.y);
        }
      }
      if (released & 1) {
        triggerAt = null;
        var d = downInfo;
        downInfo = null;
        if (!d || d.id !== e.pointerId || e.target !== canvas) return;
        /* the tap that turns a story card is not a shot */
        var st = (RC.app && RC.app.getState) ? RC.app.getState() : 'play';
        if (st !== 'play' || cardUp()) return;
        /* a captured mouse aims by moving, so every click is a shot */
        var dx = e.clientX - d.x, dy = e.clientY - d.y;
        if (!mouseLocked() && (dx * dx + dy * dy > CLICK_MOVE_PX * CLICK_MOVE_PX ||
            nowMs() - d.t > CLICK_TIME_MS)) return;
        var r = canvas.getBoundingClientRect();
        if (!r.width || !r.height) return;
        /* a captured mouse has no place on the screen: the middle of it */
        if (mouseLocked()) { fireInput(0, 0); return; }
        fireInput(((e.clientX - r.left) / r.width) * 2 - 1,
                  -((e.clientY - r.top) / r.height) * 2 + 1);
      }
    }
    canvas.addEventListener('pointerdown', buttonEdges);
    canvas.addEventListener('pointermove', buttonEdges);
    canvas.addEventListener('pointerup', buttonEdges);
    window.addEventListener('pointermove', buttonEdges);
    window.addEventListener('pointerup', buttonEdges);
    /* a lost window ends the aim hold; a button still held then does not
       start it again, only a new press does */
    canvas.addEventListener('pointercancel', cancelFire);
    document.addEventListener('pointerlockchange', onLockChange);
  }

  /* Edge latch: a polled edge misses a quick tap when the frame rate is
   low, so the key press itself is remembered until the next update has
   used it (the walking player's enter/exit key acts on keydown
   directly for the same reason). Touch buttons drive the polled path
   through RC.core.input.keys and need no latch. */
  var keysLatched = false;
  function bindKeyLatch() {
    if (keysLatched || typeof window === 'undefined' || !window.addEventListener) return;
    keysLatched = true;
    /* capture phase: this runs before the quest and hospital cards'
       own key handlers, so a press that closes a card still sees the
       card up here */
    window.addEventListener('keydown', function (e) {
      /* typing in a text field (the garage plate) is not a game key:
         the panel stops these keys in the bubble phase, but this
         listener runs in the capture phase, before the panel */
      if (e.target && e.target.tagName === 'INPUT') return;
      if (e.repeat || struggling()) return;
      if (!canAct() && actionCodes('reload').indexOf(e.code) !== -1) {
        prevReloadDown = true;
        return;
      }
      /* the card check comes first: the hospital card shows in the
         intro state, and its closing press must not become a shot on
         the first play frame after dismissal */
      if (cardUp()) {
        /* the press goes to the card, not to the gun: remember nothing,
           and no shot until the fire key is released (the polled edge
           still sees the key held down after the card closes) */
        if (fireCodes().indexOf(e.code) !== -1) fireHoldUntilRelease = true;
        return;
      }
      var st = (RC.app && typeof RC.app.getState === 'function') ?
        RC.app.getState() : 'play';
      if (st !== 'play' || !canAct()) {
        /* a fire key pressed outside play (intro cards, menu, pause)
           must not become a shot on the first play frame while the key
           is still held down */
        if (fireCodes().indexOf(e.code) !== -1) fireHoldUntilRelease = true;
        return;
      }
      if (fireCodes().indexOf(e.code) !== -1) fireLatched = true;
      else if (actionCodes('reload').indexOf(e.code) !== -1) reloadLatched = true;
      else if (actionCodes('interact').indexOf(e.code) !== -1) interactLatched = true;
    }, true);
    window.addEventListener('keyup', function (e) {
      if (fireCodes().indexOf(e.code) !== -1) fireHoldUntilRelease = false;
    }, true);
  }

  /* ---- phone fire button (join seam: the button calls fire()) ---- */

  var fireBtn = null;
  var fireRect = null;
  var fireRectFoot = null;
  var fireRectFootShort = null;
  var coarseMql = null;

  function isTouchDevice() {
    if (typeof window === 'undefined') return false;
    if (window.innerWidth < 761) return true;
    if (typeof navigator !== 'undefined' && (navigator.maxTouchPoints || 0) > 0) {
      return true;
    }
    if (window.matchMedia) {
      try {
        if (!coarseMql) coarseMql = window.matchMedia('(pointer: coarse)');
        return !!coarseMql.matches;
      } catch (e) {}
    }
    return false;
  }

  // A touch held across a weapon switch or a grab belongs to the old action.
  function tapAction(button, act) {
    var start;
    button.addEventListener('pointerdown', function () { start = combat.revision; });
    button.addEventListener('pointercancel', function () { start = null; });
    button.addEventListener('click', function (e) {
      if (canAct() && (!e.detail || start === combat.revision)) act();
    });
  }

  function buildFireButton() {
    if (fireBtn || typeof document === 'undefined') return;
    var touch = (RC.data && RC.data.inputMap && RC.data.inputMap.touch) || {};
    fireRect = touch.fireButton || { x: 0.76, y: 0.58, w: 0.20, h: 0.12 };
    /* on foot the chase camera puts the parked car on the right, under
       the reserved rect — mirror the button to the clear left edge */
    fireRectFoot = { x: 0.04, y: fireRect.y, w: fireRect.w, h: fireRect.h };
    /* Short portrait screens put the dash top inside the full-height
       foot rect. Same left/width, 1% lower so Walk and Fire have a gap,
       and ending at 67% of the viewport above the dash; tall phones
       keep the full rect. */
    fireRectFootShort = { x: fireRectFoot.x, y: fireRectFoot.y + 0.01,
      w: fireRectFoot.w, h: Math.min(fireRectFoot.h, 0.66 - fireRectFoot.y) };
    var rect = fireRect;
    fireBtn = document.createElement('button');
    fireBtn.id = 'btn-fire';
    fireBtn.type = 'button';
    fireBtn.textContent = 'Fire';
    fireBtn.style.cssText = 'position:fixed;left:' + (rect.x * 100) + '%;top:' +
      (rect.y * 100) + '%;width:' + (rect.w * 100) + '%;height:' + (rect.h * 100) +
      '%;z-index:12;background:rgba(10,12,16,0.72);color:#f2f2ee;border:1px solid ' +
      'rgba(255,255,255,0.25);border-radius:10px;font:bold 16px sans-serif;' +
      'touch-action:manipulation;display:none;';
    var held = false;
    fireBtn.addEventListener('pointerdown', function () {
      var long = longGun();
      held = !!(long && long.auto && canAct());
      if (held) { triggerAt = {}; fireInput(); }
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (type) {
      fireBtn.addEventListener(type, function () { triggerAt = null; });
    });
    tapAction(fireBtn, function () { if (!held) fireInput(); held = false; });
    document.body.appendChild(fireBtn);
  }

  /* Phone aim button: tap toggles the over-the-shoulder aim on foot
     (holding it would need a third thumb — the stick and Fire already
     take the left thumb). Desktop aims with the right mouse button
     instead (bindPointer). Shown and positioned by syncButton. */
  function buildAimButton() {
    if (aimBtn || typeof document === 'undefined') return;
    var touch = (RC.data && RC.data.inputMap && RC.data.inputMap.touch) || {};
    aimRect = touch.aimButton || { x: 0.76, y: 0.74, w: 0.20, h: 0.10 };
    aimBtn = document.createElement('button');
    aimBtn.id = 'btn-aim';
    aimBtn.type = 'button';
    aimBtn.textContent = 'Aim';
    aimBtn.style.cssText = 'position:fixed;left:' + (aimRect.x * 100) + '%;top:' +
      (aimRect.y * 100) + '%;width:' + (aimRect.w * 100) + '%;height:' + (aimRect.h * 100) +
      '%;z-index:12;background:rgba(10,12,16,0.72);color:#f2f2ee;border:1px solid ' +
      'rgba(255,255,255,0.25);border-radius:10px;font:bold 16px sans-serif;' +
      'touch-action:manipulation;display:none;';
    tapAction(aimBtn, function () { aimToggle = !aimToggle; });
    document.body.appendChild(aimBtn);
  }

  /* Visibility follows the app state (the shell calls this on every
     state change, like the walking player's touch button) and is
     refreshed each update so a story card hides it again. */
  function syncButton() {
    var allowed = canAct(), onFoot = RC.player.state.mode === 'foot';
    var pausing = RC.app.getState() === 'pause';
    if (lastAllowed !== allowed || lastFoot !== onFoot || paused !== pausing) {
      /* Pause gives the cursor back. A right-button release anywhere
         in the menu still ends the hold before play resumes. */
      var keepAim = onFoot && !combat.unarmed &&
        ((pausing && state.aiming) || (paused && allowed));
      paused = pausing;
      lastAllowed = allowed;
      lastFoot = onFoot;
      clearActions(keepAim);
    }
    combat.sync(allowed && onFoot, aimHeld || aimToggle);
    syncAimLock();               /* a menu or a card gives the mouse back */
    if (!fireBtn) return;
    var tall = window.innerHeight > window.innerWidth;
    /* Below 800px tall the full foot rect reaches the dash; the short
       rect moves the top down slightly and trims the height. */
    var shortFoot = onFoot && tall && window.innerHeight < 800;
    var r = (onFoot && tall && fireRectFoot) ?
      (shortFoot && fireRectFootShort ? fireRectFootShort : fireRectFoot) : fireRect;
    if (r) {
      fireBtn.style.left = (r.x * 100) + '%';
      fireBtn.style.top = (r.y * 100) + '%';
      fireBtn.style.width = (r.w * 100) + '%';
      fireBtn.style.height = (r.h * 100) + '%';
    }
    var show = allowed && state.equipped && isTouchDevice();
    var label = combat.unarmed ? 'Punch' : HEAVY[combat.heavy] ? HEAVY[combat.heavy].verb : 'Fire';
    if (fireBtn.textContent !== label) fireBtn.textContent = label;
    fireBtn.style.display = show ? 'block' : 'none';
    /* Aim button: phone, on foot only (aim exists on foot), same play
       rules as Fire; .held mirrors the aim state (style.css) */
    if (aimBtn) {
      var ar = aimRect || { x: 0.76, y: 0.74, w: 0.20, h: 0.10 };
      aimBtn.style.left = (ar.x * 100) + '%';
      aimBtn.style.top = (ar.y * 100) + '%';
      aimBtn.style.width = (ar.w * 100) + '%';
      aimBtn.style.height = (ar.h * 100) + '%';
      aimBtn.style.display = (show && onFoot) ? 'block' : 'none';
      label = combat.unarmed ? 'Guard' : 'Aim';
      if (aimBtn.textContent !== label) aimBtn.textContent = label;
      var held = combat.guarding || state.aiming;
      if (aimBtn.getAttribute('aria-pressed') !== String(held)) {
        aimBtn.classList.toggle('held', held);
        aimBtn.setAttribute('aria-pressed', String(held));
      }
    }
  }

  /* ---- ammo ---- */

  function ammoData() {
    var t = RC.data && RC.data.tuning && RC.data.tuning.weapons;
    return (t && t.pistol) || null;
  }

  function initAmmo() {
    if (ammo) return;
    var d = ammoData() || {};
    ammo = {
      mag: typeof d.magSize === 'number' ? d.magSize : 12,
      reserve: typeof d.startReserve === 'number' ? d.startReserve : 0,
      reloading: false,
      reloadT: 0
    };
  }

  /* ---- the pistol on the ground, after he has given up ---- */

  var PICKUP_REACH = 1.3, fallen = null;

  /* from where his hand let go of it, to lie flat at `floor` */
  function drop(at, quaternion, floor) {
    undrop();
    var mesh = RC.models.pistol(null, true);
    mesh.name = 'dropped-pistol';
    mesh.userData.showHand(false);
    mesh.traverse(function (o) { o.userData.weaponEffect = true; });
    mesh.position.copy(at);
    mesh.quaternion.copy(quaternion);
    RC.core.scene.add(mesh);
    fallen = { mesh: mesh, floor: floor + 0.025, fall: 0,
      flat: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, RC.player.state.heading, Math.PI / 2, 'YXZ')) };
    state.dropped = true;
    cancelFire();
    RC.jobs.say('Pistol on the ground \u00b7 to pick it up, stand by it and ' +
      (isTouchDevice() ? 'tap the weapon button' : 'press 2'));
  }

  function settle(dt) {
    if (!fallen) return;
    var p = fallen.mesh.position;
    if (p.y <= fallen.floor) return;
    fallen.fall += 9.81 * dt;
    p.y = Math.max(fallen.floor, p.y - fallen.fall * dt);
    fallen.mesh.quaternion.rotateTowards(fallen.flat, 9 * dt);
    if (p.y === fallen.floor) fallen.mesh.quaternion.copy(fallen.flat);
  }

  function inReach() {
    var ps = RC.player.state;
    return !!fallen && ps.mode === 'foot' && !RC.arrest.active &&
      Math.hypot(fallen.mesh.position.x - ps.pos.x, fallen.mesh.position.z - ps.pos.z) < PICKUP_REACH;
  }

  function undrop() {
    if (fallen && fallen.mesh.parent) fallen.mesh.parent.remove(fallen.mesh);
    fallen = null;
    state.dropped = false;
  }

  function pickUp() {
    if (!inReach()) return false;
    undrop();
    return true;
  }

  /* The fine of an arrest: takes no more than the wallet holds. */
  function payFine() {
    undrop();                    /* taken in, and handed back with the rest */
    var fine = RC.data.police.bustedFine;
    var paid = Math.min(RC.save.wallet(), fine);
    return { fine: fine, paid: RC.save.spendWallet(paid) ? paid : 0 };
  }

  /* A respawn: a loaded pistol and at least the starting reserve. More
     than that stays his, and nothing adds up over several respawns. */
  function restock() {
    undrop();
    var kept = ammo ? ammo.reserve : 0;
    emptyHeavy();                /* the police keep the heavy things */
    if (RC.warhead) RC.warhead.recover();
    ammo = null;                 /* drops a reload cut short by the arrest */
    initAmmo();
    ammo.reserve = Math.max(ammo.reserve, kept);
    reloadLatched = fireLatched = false;
    state.equipped = true;
    syncButton();
  }

  /* of the gun in his hands; 'pistol' asks for that one whatever he holds */
  function ammoState(of) {
    var long = of !== 'pistol' && longGun();
    if (long) {
      var s = RC.extraWeapons.ammo(inHand());
      return { mag: s.mag, magSize: s.magSize, reserve: s.reserve, reserveCap: s.reserveCap,
        reloading: s.reloading, reloadRemaining: s.reloading ? Math.max(0, s.t) : 0 };
    }
    var d = ammoData() || {};
    return {
      mag: ammo ? ammo.mag : 0,
      magSize: typeof d.magSize === 'number' ? d.magSize : 0,
      reserve: ammo ? ammo.reserve : 0,
      reserveCap: typeof d.reserveCap === 'number' ? d.reserveCap : 0,
      reloading: ammo ? ammo.reloading : false,
      reloadRemaining: ammo && ammo.reloading ? Math.max(0, ammo.reloadT) : 0
    };
  }

  /* Documented hook for dropped ammo from armed people when the
     pedestrian module lands; world pickups use it too. */
  /* spare rounds for any of them, up to what can be carried (ammo-caches.js) */
  function ammoRoom(kind) {
    if (kind === 'pistol') {
      var d = ammoData() || {};
      return ammo ? (typeof d.reserveCap === 'number' ? d.reserveCap : 60) - ammo.reserve : 0;
    }
    var long = RC.extraWeapons && RC.extraWeapons.GUNS[kind];
    if (long) return long.cap - RC.extraWeapons.ammo(kind).reserve;
    return HEAVY[kind] ? HEAVY[kind].cap - carried[kind] : 0;
  }

  /* returns how many fitted in */
  function addAmmo(kind, n) {
    var fits = Math.max(0, Math.min(n, ammoRoom(kind)));
    if (!fits) return 0;
    if (kind === 'pistol') addReserve(fits);
    else if (RC.extraWeapons && RC.extraWeapons.GUNS[kind]) RC.extraWeapons.ammo(kind).reserve += fits;
    else carried[kind] += fits;
    syncButton();
    return fits;
  }

  function addReserve(n) {
    if (!ammo || !(n > 0)) return ammo ? ammo.reserve : 0;
    var d = ammoData() || {};
    var cap = typeof d.reserveCap === 'number' ? d.reserveCap : 60;
    ammo.reserve = Math.min(cap, ammo.reserve + n);
    return ammo.reserve;
  }

  /* Edge-polled action key from RC.data.inputMap.keys[name], same
     pattern as the fire key (pointer entries excluded). */
  function actionCodes(name) {
    var map = RC.data && RC.data.inputMap;
    var keys = (map && map.keys && map.keys[name]) || [];
    var out = [];
    for (var i = 0; i < keys.length; i++) {
      if (keys[i] === 'PointerClick' || keys[i] === 'PointerDrag') continue;
      out.push(keys[i]);
    }
    return out;
  }

  function actionDown(name) {
    var input = RC.core && RC.core.input;
    var codes = actionCodes(name);
    if (!input || !input.keys) return false;
    for (var i = 0; i < codes.length; i++) {
      if (input.keys[codes[i]]) return true;
    }
    return false;
  }

  function playerPos() {
    var foot = onFootState();
    if (foot) return foot.pos;
    var st = RC.car && RC.car.state;
    return st && st.pos ? st.pos : null;
  }

  function playerKmh() {
    var st = RC.car && RC.car.state;
    return st ? Math.abs(st.speed) * 3.6 : 0;
  }

  function wantedNow() {
    return RC.police && RC.police.state ? RC.police.state.wanted : 0;
  }

  function clickSound() {
    if (RC.audio && typeof RC.audio.click === 'function') {
      try { RC.audio.click(); } catch (e) { /* a broken sound never blocks play */ }
    }
  }

  function buildPickups() {
    if (pickupsBuilt || !scene) return;
    var d = ammoData() || {};
    var spots = d.pickups || [];
    for (var i = 0; i < spots.length; i++) {
      var mesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 0.3, 0.36),
        new THREE.MeshStandardMaterial({ color: 0x5f6b3a, roughness: 0.9 })
      );
      mesh.position.set(spots[i].x, 0.15, spots[i].z);
      var lid = new THREE.Mesh(
        new THREE.BoxGeometry(0.54, 0.06, 0.4),
        new THREE.MeshStandardMaterial({ color: 0xb08d3e, roughness: 0.7 })
      );
      lid.position.y = 0.18;
      mesh.add(lid);
      scene.add(mesh);
      pickups.push({ x: spots[i].x, z: spots[i].z, mesh: mesh, active: true, timer: 0 });
    }
    pickupsBuilt = true;
  }

  /* a dedicated city gives these out and restocks them (lan/state.js) */
  function cityStocks() { return !!(RC.lan && RC.lan.id && RC.lan.dedicated); }

  function takeAmmo(p) {
    var d = ammoData() || {};
    addReserve(typeof d.pickupAmount === 'number' ? d.pickupAmount : 12);
    p.active = false;
    p.mesh.visible = false;
    p.timer = typeof d.pickupRespawnSec === 'number' ? d.pickupRespawnSec : 60;
  }

  function takeStand(s) {
    var k = HEAVY[s.kind];
    carried[s.kind] = Math.min(k.cap, carried[s.kind] + k.give);
    found[s.kind] = true;
    s.wait = 60;
    s.mesh.visible = false;
    clickSound();
  }

  /* the city's answer to RC.lanState.pickUp: place i of spots() is his */
  function grantSpot(i) {
    if (pickups[i]) takeAmmo(pickups[i]);
    else if (stands[i - pickups.length]) takeStand(stands[i - pickups.length]);
  }

  function updatePickups(dt, pp) {
    var d = ammoData() || {};
    var radius = typeof d.pickupRadius === 'number' ? d.pickupRadius : 4;
    var cap = typeof d.reserveCap === 'number' ? d.reserveCap : 60;
    for (var i = 0; i < pickups.length; i++) {
      var p = pickups[i];
      if (p.active) {
        p.mesh.rotation.y += dt * 1.5;
        if (!pp || !ammo || ammo.reserve >= cap) continue;
        var dx = p.x - pp.x, dz = p.z - pp.z;
        if (dx * dx + dz * dz <= radius * radius) {
          if (!(RC.lanState && RC.lanState.pickUp(0, i))) takeAmmo(p);
        }
      } else if (!cityStocks()) {
        p.timer -= dt;
        if (p.timer <= 0) {
          p.active = true;
          p.mesh.visible = true;
        }
      }
    }
  }

  /* the shotgun, SMG or rifle in his hands, or none */
  function longGun() {
    var G = RC.extraWeapons;
    return (G && G.GUNS[inHand()]) || null;
  }

  /* what he holds: at the wheel, whatever he aims from the window */
  function inHand() {
    var d = RC.driveBy;
    if (d && d.active) return d.weapon() === 'smg' ? 'smg' : null;
    return combat.heavy;
  }

  function longSound(id) {
    if (id === 'smg') { playGunshot(1.55, 0.6); return; }
    if (id === 'shotgun') {
      playGunshot(0.62, 1.2);
      noise(0.45, 2200, 120, 0.8);
      setTimeout(function () { noise(0.07, 1500, 900, 0.35); }, 330);    /* the pump */
      setTimeout(function () { noise(0.07, 1100, 2000, 0.35); }, 500);
      return;
    }
    playGunshot(0.8, 1.2);
    noise(0.9, 6000, 250, 0.45);
    setTimeout(function () { noise(0.06, 2500, 2500, 0.3); }, 700);      /* the bolt */
  }

  function startReload() {
    if (longGun()) return RC.extraWeapons.reload(inHand());
    if (combat.heavy || state.dropped) return false;
    var d = ammoData() || {};
    if (!ammo || ammo.reloading) return false;
    var size = typeof d.magSize === 'number' ? d.magSize : 12;
    if (ammo.mag >= size || ammo.reserve <= 0) return false;
    ammo.reloading = true;
    if (RC.player && RC.player.syncPistolPose) RC.player.syncPistolPose();
    ammo.reloadT = typeof d.reloadTime === 'number' ? d.reloadTime : 1.5;
    return true;
  }

  function tryShopRestock() {
    var d = ammoData() || {};
    var shop = d.shop || {};
    var pois = RC.data && RC.data.pois;
    var poi = pois && pois[shop.poi || 'shop'];
    var pp = playerPos();
    if (!ammo || !poi || !pp) return false;
    if (state.aiming) return false;    /* nobody sells to a man aiming at him */
    /* sold over the counter inside: not through the wall or from the car */
    var rooms = RC.legacyShopRooms;
    if (!rooms || !rooms.atCounter('buildings.shop', poi, RC.player && RC.player.state)) return false;
    var qm = pois.questMarkers || {};
    var stopKmh = typeof qm.belowKmh === 'number' ? qm.belowKmh : 5;
    if (playerKmh() >= stopKmh) return false;         /* stop inside the marker */
    if (wantedNow() > 0) return false;                 /* no buying with stars */
    var cap = typeof d.reserveCap === 'number' ? d.reserveCap : 60;
    if (ammo.reserve >= cap) return false;             /* already full */
    if (!RC.save || typeof RC.save.spendWallet !== 'function') return false;
    if (!RC.save.spendWallet(typeof shop.price === 'number' ? shop.price : 50)) return false;
    ammo.reserve = cap;                                /* restock fills the reserve */
    clickSound();
    return true;
  }

  /* ---- the pistol ---- */

  /* The quest card lets taps fall through to the canvas on purpose
     (a phone player can still drive with the card up), so no shot may
     fire while it is open — the same visibility signal the HUD reads
     for its action buttons. */
  function cardUp() {
    if (typeof document === 'undefined' || !document.getElementById) return false;
    /* the hospital card lets taps through too and is removed when it
       closes, so its presence alone means a card is up */
    if (document.getElementById('mission-card5')) return true;
    var card = document.getElementById('quest-card');
    return !!(card && card.style.display !== 'none');
  }

  /* ---- launcher, grenades, TNT ----
   * Found lying by the road where he starts; each goes off through RC.blast.
   * speed m/s as it leaves him, up m/s added to a throw, fuse s, wait ms. */
  var HEAVY = {
    launcher: { blast: 'rocket', give: 2, cap: 6, speed: 45, up: 0, fuse: 3, wait: 1500, verb: 'Launch' },
    grenade: { blast: 'grenade', give: 3, cap: 8, speed: 15, up: 3.5, fuse: 2.5, wait: 900, verb: 'Throw' },
    tnt: { blast: 'tnt', give: 1, cap: 4, speed: 7, up: 2.5, fuse: 5, wait: 1200, verb: 'Throw' },
    /* only from the bunker vault, and not thrown: js/warhead.js */
    warhead: { verb: 'Arm' }
  };
  var carried = { launcher: 0, grenade: 0, tnt: 0 };
  var STILL = 0.4, RECHECK = 0.2;  /* m/s, and s between looks under one at rest */
  var flying = [], trail = [], spent = [], stands = [], held = {}, heavyAt = -1e9, trailLook = null;

  /* Inventory modules register their actual stock/refill operation here. */
  var inventoryGrants = Object.create(null);

  function registerInventoryItem(id, grant) {
    inventoryGrants[id] = grant;
  }

  registerInventoryItem('pistol', function () {
    initAmmo();
    var data = ammoData() || {};
    ammo.mag = typeof data.magSize === 'number' ? data.magSize : 12;
    ammo.reserve = typeof data.reserveCap === 'number' ? data.reserveCap : 60;
    ammo.reloading = false;
    ammo.reloadT = 0;
    state.equipped = true;
  });

  Object.keys(HEAVY).forEach(function (kind) {
    if (kind === 'warhead') return;
    registerInventoryItem(kind, function () { carried[kind] = HEAVY[kind].cap; found[kind] = true; });
  });

  function grantAll() {
    Object.keys(inventoryGrants).forEach(function (id) { inventoryGrants[id](); });
    syncButton();
  }

  function carriedOf(kind) {
    if (RC.extraWeapons && RC.extraWeapons.GUNS[kind]) return RC.extraWeapons.owned(kind) ? 1 : 0;
    return carried[kind] || 0;
  }
  var found = {};                  /* picked up at least once this time */

  /* a burst of filtered noise, or a beep, on the game's own output */
  function noise(seconds, from, to, loud) {
    var out = audioOut();
    if (!out) return;
    var c = out.ctx, data = c.createBuffer(1, Math.ceil(c.sampleRate * seconds), c.sampleRate);
    var d = data.getChannelData(0);
    for (var i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    var src = c.createBufferSource(), low = c.createBiquadFilter(), gain = c.createGain();
    src.buffer = data;
    low.type = 'lowpass';
    low.frequency.setValueAtTime(from, c.currentTime);
    low.frequency.exponentialRampToValueAtTime(to, c.currentTime + seconds);
    gain.gain.value = loud;
    src.connect(low).connect(gain).connect(out.master);
    src.start();
  }
  function beep() {
    var out = audioOut();
    if (!out) return;
    var c = out.ctx, osc = c.createOscillator(), gain = c.createGain();
    osc.frequency.value = 1900;
    gain.gain.setValueAtTime(0.12, c.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.09);
    osc.connect(gain).connect(out.master);
    osc.start();
    osc.stop(c.currentTime + 0.1);
  }

  function puff(at, size, life, grey) {
    if (!trailLook) trailLook = sparkTexture();
    var s = spent.pop() || new THREE.Sprite(new THREE.SpriteMaterial({ map: trailLook,
      transparent: true, depthWrite: false }));
    s.material.color.set(grey);
    s.material.opacity = 0.8;
    s.position.copy(at);
    s.scale.setScalar(size);
    s.userData.weaponEffect = true;
    scene.add(s);
    trail.push({ mesh: s, t: life, life: life, size: size });
  }

  function rocketMesh() {
    var group = new THREE.Group();
    var body = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.42, 10),
      new THREE.MeshStandardMaterial({ color: 0x56603a, roughness: 0.6 }));
    body.rotation.x = -Math.PI / 2;
    var head = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.18, 10),
      new THREE.MeshStandardMaterial({ color: 0x373f27, roughness: 0.6 }));
    head.rotation.x = -Math.PI / 2;
    head.position.z = -0.3;
    group.add(body, head);
    return group;
  }

  /* what the picture leaves out behind him stops no shot */
  function pastCut(camera) {
    if (camera.near > 0.1) ray.ray.origin.addScaledVector(ray.ray.direction, camera.near);
  }

  function giveWarhead() {
    carried.warhead = 1;
    combat.select('warhead');
    syncButton();
  }

  function takeWarhead() {
    carried.warhead = 0;
    if (combat.heavy === 'warhead') combat.holster();
    syncButton();
  }

  function launch(x, y) {
    var kind = combat.heavy, k = HEAVY[kind];
    if (kind === 'warhead') return RC.warhead.use();
    if (!carried[kind]) return { fired: false, reason: 'empty' };
    var t = nowMs();
    if (t - heavyAt < k.wait) return { fired: false, reason: 'cooldown' };
    if (!camera || !scene) discover();
    if (!camera || !scene) return { fired: false, reason: 'no-camera-or-scene' };
    var gun = gunPose(), from = gun.pos.clone(), dir = gun.dir.clone().normalize();
    var ps = RC.player.state;
    from.set(ps.pos.x, from.y + (kind === 'launcher' ? 0.15 : 0.35), ps.pos.z).addScaledVector(dir, 0.55);
    /* aimed, or clicked on: it goes for what is under the sights */
    if (state.aiming || typeof x === 'number') {
      camera.updateMatrixWorld();
      if (!ray) ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(x || 0, y || 0), camera);
      pastCut(camera);
      ray.far = 120;
      var hit = firstImpact(ray);
      var at = hit ? hit.point.clone() : ray.ray.at(60, new THREE.Vector3());
      ray.far = Infinity;
      dir = at.sub(from).normalize();
    }
    var mesh = kind === 'launcher' ? rocketMesh() : RC.models.heavyWeapons.make(kind);
    mesh.position.copy(from);
    mesh.lookAt(from.clone().sub(dir));
    mesh.traverse(function (o) { o.userData.weaponEffect = true; });
    scene.add(mesh);
    var speed = dir.multiplyScalar(k.speed);
    speed.y += k.up;
    flying.push({ kind: kind, mesh: mesh, v: speed, t: k.fuse, dot: 0, beep: 0 });
    if (RC.lan && RC.lan.id && RC.lanArms) RC.lanArms.thrown(kind, from, speed);
    if (!(RC.cheats && RC.cheats.infiniteAmmo)) carried[kind]--;
    heavyAt = lastFireAt = t;
    if (kind === 'launcher') noise(0.7, 5000, 250, 0.7);
    else noise(0.22, 900, 2600, 0.25);
    var report = reportShooting(from, null);
    if (!carried[kind]) combat.holster();
    syncButton();
    return { fired: true, reason: 'ok', witnesses: report.witnesses, star: report.star };
  }

  /* How loud something at that place is here, 1 beside him. */
  function near(at) {
    var ps = RC.player.state, me = ps.mode === 'foot' ? ps.pos : RC.car.state.pos;
    return Math.max(0, 1 - Math.hypot(at.x - me.x, at.z - me.z) / 80);
  }

  /* A friend's rocket, grenade or charge in the air (lan/arms.js): flown as
     his own is, only to be seen. The explosion comes from his machine. */
  function ghostThrow(kind, from, speed, seat) {
    if (!camera || !scene) discover();
    if (!scene || !RC.models.heavyWeapons || !HEAVY[kind] || kind === 'warhead') return;
    var mesh = kind === 'launcher' ? rocketMesh() : RC.models.heavyWeapons.make(kind);
    mesh.position.set(from.x, from.y, from.z);
    mesh.lookAt(mesh.position.clone().sub(speed));
    mesh.traverse(function (o) { o.userData.weaponEffect = true; });
    scene.add(mesh);
    flying.push({ kind: kind, mesh: mesh, v: new THREE.Vector3(speed.x, speed.y, speed.z),
      t: HEAVY[kind].fuse, dot: 0, beep: 0, ghost: seat });
    var loud = near(from);
    if (loud) noise(kind === 'launcher' ? 0.7 : 0.22, kind === 'launcher' ? 5000 : 900,
      kind === 'launcher' ? 250 : 2600, (kind === 'launcher' ? 0.7 : 0.25) * loud);
  }

  /* His explosion has gone off: his oldest of that kind still in the air
     is it. Wherever ours has got to: a paused or slow screen lags far behind. */
  function ghostGone(kind, seat) {
    for (var i = 0; i < flying.length; i++) {
      var f = flying[i];
      if (f.ghost !== seat || HEAVY[f.kind].blast !== kind) continue;
      scene.remove(flying.splice(i, 1)[0].mesh);
      return;
    }
  }

  /* the thrower's own figure does not stop what leaves his hand */
  function thrower(object, seat) {
    for (var o = object; o; o = o.parent) if (o.userData.lanSeat === seat) return true;
    return false;
  }

  /* One short step of a thing in the air: what it meets on the way. */
  function meets(from, step) {
    var length = step.length();
    if (length < 1e-4) return null;
    ray.set(from, step.clone().divideScalar(length));
    ray.camera = camera;
    ray.far = length + 0.05;
    var hit = firstImpact(ray);
    ray.far = Infinity;
    return hit || null;
  }

  /* What a tank shell meets on one step of its way. The player is solid
     for it too, unless the shell has left their own gun. */
  function shellMeets(from, step, gun) {
    if (!camera || !scene) discover();
    if (!scene) return null;
    if (!ray) ray = new THREE.Raycaster();
    tagMovingCars();
    tagWorldCars();
    shellFrom = gun;
    var hit = meets(from, step);
    shellFrom = null;
    return hit;
  }

  /* The shell itself strikes that thing: nothing round it is harmed.
     -> 'car', 'person', 'aircraft', 'player' or 'solid' */
  function shellStrike(hit, dir, gun, byPlayer, sparingWalls) {
    var ps = RC.player && RC.player.state, own = [RC.car.mesh];
    if (ps && ps.car) own.push(ps.car.mesh);
    var tanks = ((RC.armyResponse && RC.armyResponse.units) || []).map(function (u) { return u.tank; });
    if (RC.tankDrive) tanks.push(RC.tankDrive.tank);
    if (RC.lanTanks) tanks = tanks.concat(RC.lanTanks.tanks());
    tanks.forEach(function (t) { if (t) own.push(t.group); });
    /* a friend, or the car one drives: their own machine takes the harm */
    if (RC.lan && RC.lan.id && RC.lanCombat && RC.lanCombat.shelled(hit.object, SHELL_DAMAGE, dir)) {
      if (tagOf(hit.object) && tagOf(hit.object).kind === 'person') spawnBlood(hit.point, tagOf(hit.object).root, dir);
      return 'friend';
    }
    var tag = tagOf(hit.object), car = null, figure = false;
    for (var o = hit.object; o; o = o.parent) {
      if (own.indexOf(o) >= 0 && o !== gun) car = o;
      if (o.userData.ownPlayer) figure = true;
    }
    if (!car && tag && tag.kind === 'car') car = tag.root;
    if (car) {
      /* an army tank nobody has taken wears the armour of one that is */
      var bare = !car.userData.armour && !car.userData.plate && tanks.some(function (t) { return t && t.group === car; });
      RC.car.health.damage(car, bare ? SHELL_DAMAGE * 0.12 : SHELL_DAMAGE, null, hit.point, true);
      return 'car';
    }
    if (tag && tag.kind === 'person') {
      spawnBlood(hit.point, tag.root, dir);
      if (!tag.root.userData.lanSeat && startFall(tag.root, dir) && byPlayer) {
        reportPersonHarm(tag.root, hit.point);
      }
      return 'person';
    }
    if (tag && tag.kind === 'aircraft') {
      RC.airPursuit.damage(SHELL_DAMAGE);
      return 'aircraft';
    }
    if (figure && ps && ps.mode === 'foot') {
      playerBlastHarm(0, { x: hit.point.x - dir.x, z: hit.point.z - dir.z }, 1);
      return 'player';
    }
    if (sparingWalls) return 'solid';
    /* a wall gives way where it is struck, as far as the shell is wide */
    /* just outside it: a wall counts only a burst that is in front of it */
    var at = hit.point.clone().addScaledVector(dir, -0.4);
    if (RC.buildingDamage && RC.buildingDamage.blast) {
      RC.buildingDamage.blast(at, SHELL_BREACH, SHELL_JOULES);
    }
    if (RC.furnitureImpact) RC.furnitureImpact.blast(at, SHELL_BREACH, SHELL_JOULES);
    return 'solid';
  }

  function burst(f, at) {
    scene.remove(f.mesh);
    if (f.ghost) return;
    if (RC.blast) RC.blast.detonate(at, { kind: HEAVY[f.kind].blast, owner: 'player' });
  }

  function updateHeavy(dt) {
    if (!ray) ray = new THREE.Raycaster();
    for (var i = flying.length - 1; i >= 0; i--) {
      var f = flying[i], p = f.mesh.position, rocket = f.kind === 'launcher';
      var time = Math.min(dt, 0.1), over = false;
      /* one lying still stays so, and looks for its support now and then */
      var resting = !rocket && f.rest > 0;
      if (resting) f.rest -= dt;
      else if (!rocket) f.v.y -= 9.81 * time;
      var step = resting ? new THREE.Vector3() : f.v.clone().multiplyScalar(time);
      var hit = !resting && meets(p, step);    /* a skipped small step sinks it in */
      if (hit && f.ghost && thrower(hit.object, f.ghost)) hit = null;
      var ground = RC.car.groundHeight(p.x + step.x, p.z + step.z) + (f.kind === 'tnt' ? 0.05 : 0.06);
      if (rocket) {
        if (hit) { p.copy(hit.point).addScaledVector(f.v, -0.2 / HEAVY.launcher.speed); over = true; }
        else { p.add(step); over = p.y < ground; }
      } else {
        if (hit && hit.face) {
          /* it comes off the wall with little left */
          var n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
          if (n.dot(f.v) > 0) n.negate();
          f.v.reflect(n).multiplyScalar(0.35);
        } else p.add(step);
        var held = !!hit || p.y < ground;
        if (p.y < ground) {
          p.y = ground;
          f.v.y = f.v.y < -1.5 ? -f.v.y * 0.3 : 0;
          var drag = Math.max(0, 1 - 6 * time);
          f.v.x *= drag;
          f.v.z *= drag;
        }
        if (f.v.lengthSq() > 1) f.mesh.rotation.x += 9 * time;
        else f.mesh.rotation.x = 0;
        if (held && f.v.lengthSq() < STILL * STILL) {
          f.v.set(0, 0, 0);
          f.rest = RECHECK;
        }
      }
      f.dot -= dt;
      if (f.dot <= 0 && f.v.lengthSq() > 4) {
        f.dot = rocket ? 0.015 : 0.05;
        puff(p, rocket ? 0.45 : 0.09, rocket ? 0.8 : 0.35, rocket ? 0xc9c6c0 : 0xe8e4d8);
      }
      if (f.kind === 'tnt') {
        f.beep -= dt;
        if (f.beep <= 0) { if (!f.ghost || near(p) > 0.6) beep(); f.beep = Math.max(0.15, f.t / 6); puff(p.clone().setY(p.y + 0.22), 0.22, 0.1, 0xff4a2a); }
      }
      f.t -= dt;
      if (over || f.t <= 0) {
        flying.splice(i, 1);
        burst(f, p);
      }
    }
    for (var j = trail.length - 1; j >= 0; j--) {
      var s = trail[j];
      s.t -= dt;
      s.mesh.material.opacity = 0.8 * Math.max(0, s.t / s.life);
      s.mesh.scale.setScalar(s.size * (2 - s.t / s.life));
      if (s.t <= 0) {
        scene.remove(s.mesh);
        spent.push(s.mesh);        /* the next puff is this one again */
        trail.splice(j, 1);
      }
    }
    var ps = RC.player.state;
    stands.forEach(function (s, i) {
      if (s.wait > 0) {
        if (cityStocks()) return;
        s.wait -= dt;
        if (s.wait <= 0) s.mesh.visible = true;
        return;
      }
      var k = HEAVY[s.kind];
      if (ps.mode !== 'foot' || RC.player.down || carried[s.kind] >= k.cap ||
          Math.abs(ps.pos.y - s.mesh.position.y) > 1.5 ||
          Math.hypot(ps.pos.x - s.mesh.position.x, ps.pos.z - s.mesh.position.z) > 1.3) return;
      if (!(RC.lanState && RC.lanState.pickUp(0, pickups.length + i))) takeStand(s);
    });
    if (stands.length && RC.launcherGuide) RC.launcherGuide.update(dt, stands[0].mesh, carried.launcher);
  }

  /* on the pavement right of where he starts, a few steps apart */
  function buildStands() {
    if (stands.length || !scene || !RC.models.heavyWeapons) return;
    var car = RC.car.state, fx = -Math.sin(car.heading), fz = -Math.cos(car.heading);
    ['launcher', 'grenade', 'tnt'].forEach(function (kind, i) {
      var mesh = RC.models.heavyWeapons.pickup(kind);
      var x = car.pos.x - fz * 6 + fx * (3 + i * 3), z = car.pos.z + fx * 6 + fz * (3 + i * 3);
      mesh.position.set(x, RC.car.groundHeight(x, z), z);
      scene.add(mesh);
      stands.push({ kind: kind, mesh: mesh, wait: 0 });
    });
  }

  function emptyHeavy() {
    if (RC.extraWeapons) RC.extraWeapons.empty();
    flying.forEach(function (f) { scene.remove(f.mesh); });
    flying = [];
    trail.forEach(function (s) { scene.remove(s.mesh); s.mesh.material.dispose(); });
    trail = [];
    carried = { launcher: 0, grenade: 0, tnt: 0 };
    found = {};
    stands.forEach(function (s) { s.wait = 0; s.mesh.visible = true; });
    heavyAt = -1e9;
    combat.holster();
  }

  /* player.js, after the walk: the thing in his hands, or nothing */
  function poseHeavy(body) {
    var kind = body && combat.heavy, age = nowMs() - heavyAt;
    Object.keys(held).forEach(function (k) { held[k].visible = false; });
    gunInHand = null;
    var G = RC.extraWeapons;
    if (G) G.pose(null, null);
    if (kind && longGun()) { poseLong(body, kind); return true; }
    if (!kind || !RC.models.heavyWeapons) return false;
    var prop = held[kind] || (held[kind] = RC.models.heavyWeapons.make(kind));
    prop.userData.ownPlayer = true;
    /* a thrown one has left the hand for a moment */
    prop.visible = kind === 'launcher' || age > 500;
    RC.models.heavyWeapons.hold(body, prop, kind === 'launcher' || state.aiming || age < 450, 1);
    return true;
  }

  /* Up to the shoulder to aim and to shoot, low while reloading. */
  var gunInHand = null;
  function poseLong(body, id) {
    var age = nowMs() - lastFireAt, aim = null;
    if (!RC.extraWeapons.ammo(id).reloading && (state.aiming || age < 700)) {
      aim = state.aiming ? RC.camera.aimRotation() : body.figure.getWorldQuaternion(new THREE.Quaternion());
      var kick = Math.max(0, 1 - Math.abs(age - 40) / 140) * (id === 'smg' ? 0.025 : 0.09);
      aim.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), kick));
    }
    gunInHand = RC.extraWeapons.pose(body, id, aim);
    /* through the scope he sees the road, not his own rifle */
    if (state.aiming && RC.extraWeapons.GUNS[id].scope) gunInHand.visible = false;
  }

  /* Trigger routing: while aiming, every trigger (fire key, click,
     phone Fire button) shoots through the reticle at the screen
     center; outside aim the old routes stay — the gun line for keys,
     the tapped point for pointer shots. */
  function fireInput(x, y) {
    if (!canAct() || RC.weaponWheel && RC.weaponWheel.isOpen) return false;
    if (combat.unarmed) return combat.attack('punch');
    if (combat.heavy && !longGun()) return launch(state.aiming ? 0 : x, state.aiming ? 0 : y);
    if (state.aiming) return fire(0, 0);
    if (typeof x === 'number') return fire(x, y);
    return fire();
  }

  /* Paint on the road and blades of grass stop no bullet: what they lie
     on does, at the same place. */
  var NO_STOP = /^(parked-car-|markings-|manholes|road-repairs|lawn-blades)/;

  /* A mesh wholly beyond the end of the ray. three.js looks at that only
     after testing every triangle. */
  /* the gun a shell has left: it is all that the shell passes through */
  var shellFrom = null;

  /* What a thing of the scene is to a shot: 'skip' it and all under it,
     'pass' it but not what is under it, or 'test' it. */
  function stopping(o, cast) {
    /* nor does a light: the helicopter's beam and its pool */
    if ((shellFrom ? o === shellFrom : o.userData.ownPlayer) || o.userData.lightOverlay) return 'skip';
    /* a shell asks at every step: what is hidden, such as the figure
       of a seated driver, is not worth its cost */
    if (shellFrom && !o.visible) return 'skip';
    return !o.userData.weaponEffect && !(flyingBullet && o.userData.softCover) &&
      !NO_STOP.test(o.name) ? 'test' : 'pass';
  }

  /* the nearest thing on the ray that stops it */
  function firstImpact(cast) {
    return RC.projectileCollision.first(scene, cast, function (o) { return stopping(o, cast); });
  }

  /* the car or motorbike he is driving, or null */
  function drivenMesh() {
    var now = RC.player.state;
    if (now.mode !== 'driving' || !now.car) return null;
    return now.car.kind === 'own' ? RC.car.mesh : now.car.mesh;
  }

  function aimFromWindow(drive) {
    var had = drive.car.userData.ownPlayer;
    drive.car.userData.ownPlayer = true;
    ray.ray.origin.addScaledVector(ray.ray.direction, 1.5);
    var seen = firstImpact(ray);
    var target = seen ? seen.point.clone() : ray.ray.at(200, new THREE.Vector3());
    var reach = drive.window.distanceTo(drive.from);
    ray.ray.set(drive.window, drive.from.clone().sub(drive.window).normalize());
    ray.far = reach;
    var wall = firstImpact(ray);
    ray.far = Infinity;
    if (!wall) ray.ray.set(drive.from, target.sub(drive.from).normalize());
    /* a wall at the window stops the shot there: say so, quietly */
    drive.blocked = !!wall;
    drive.car.userData.ownPlayer = had;
  }

  function fire(x, y) {
    if (!state.equipped || combat.unarmed || !canAct()) return { fired: false, reason: 'not-equipped' };
    if (cardUp()) return { fired: false, reason: 'card-up' };
    /* a click there is the big gun's (tank-drive.js) */
    if (RC.player && RC.player.state.mode === 'tank') return { fired: false, reason: 'in-tank' };
    /* it lies on the road: nothing to shoot with from a car either */
    if (state.dropped && !inHand()) return { fired: false, reason: 'dropped' };
    if (RC.player && RC.player.down) return { fired: false, reason: 'down' };
    var long = longGun(), kind = long ? inHand() : null;
    var drive = RC.driveBy && RC.driveBy.shot();
    if (combat.heavy && !long) return launch(x, y);
    /* their own car is in the way: no round leaves, and nothing is spent */
    if (drive && drive.obstructed) {
      if (RC.hud && typeof RC.hud.flash === 'function') RC.hud.flash('Blocked');
      return { fired: false, reason: 'blocked' };
    }
    var rounds = long ? RC.extraWeapons.ammo(kind) : ammo;
    var t = nowMs();
    if (t - lastFireAt < (long ? long.interval : FIRE_INTERVAL_MS)) {
      return { fired: false, reason: 'cooldown' };
    }
    /* shells go in one by one: what is in can be fired at once */
    if (long && long.shells && rounds.mag > 0) rounds.reloading = false;
    if (rounds && rounds.reloading) {
      return { fired: false, reason: 'reloading' };
    }
    if (rounds && rounds.mag <= 0 && !(RC.cheats && RC.cheats.infiniteAmmo)) {
      clickSound();  /* empty magazine: click, no shot */
      /* at the wheel the click alone says too little */
      if (RC.driveBy && RC.driveBy.active && RC.hud && typeof RC.hud.flash === 'function') {
        RC.hud.flash('Empty');
      }
      return { fired: false, reason: 'empty' };
    }
    if (!camera || !scene) discover();
    if (!camera || !scene) return { fired: false, reason: 'no-camera-or-scene' };
    lastFireAt = t;
    /* A pointer shot can arrive between player updates. Lift the barrel
       before triggerFlash reads its world position. */
    if (RC.player && RC.player.syncPistolPose) RC.player.syncPistolPose();
    state.shotsFired++;
    if (drive) RC.driveBy.kick();
    if (rounds && !(RC.cheats && RC.cheats.infiniteAmmo)) rounds.mag--;

    camera.updateMatrixWorld();
    if (!ray) ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(x || 0, y || 0), camera);
    pastCut(camera);
    var gun = typeof x === 'number' || drive ? null : gunPose();
    /* no aim assist: the shot flies straight along the aim line */
    if (gun) ray.ray.set(gun.pos, gun.dir);
    if (drive) aimFromWindow(drive);
    if (drive && drive.blocked && RC.hud && typeof RC.hud.flash === 'function') {
      RC.hud.flash('Blocked');
    }
    var origin = ray.ray.origin;
    var dir = ray.ray.direction;

    triggerFlash();
    if (long) longSound(kind);
    else playGunshot();

    var pose = onFootState() && RC.player.crouch();
    var held = !drive && (state.aiming || long || pose && pose.active) && RC.player.heldPistol;
    var from = ray.ray.origin.clone(), aim = ray.ray.direction.clone();
    var right = new THREE.Vector3().crossVectors(aim, camera.up).normalize();
    var up = new THREE.Vector3().crossVectors(right, aim);
    var cone = long ? (state.aiming || drive ? long.aimed : long.hip) : 0;
    var range = long ? long.range : Infinity;
    var shooter = RC.player.state.pos;
    var shotAt = drive ? drive.from.clone() :
      held ? held.userData.muzzle.getWorldPosition(new THREE.Vector3()) :
      new THREE.Vector3(shooter.x, shooter.y + 1.3 + RC.homes.height(), shooter.z);

    /* each pellet flies by itself; the pistol and the rest have one */
    var shots = [], victimRoot = null, pellets = long ? long.pellets : 1;
    var ownCar = drive ? drive.car : drivenMesh();
    if (ownCar) ownCar.userData.ownPlayer = true;      /* his own car stops nothing */
    for (var n = 0; n < pellets; n++) {
      var dir = aim.clone();
      if (cone) {
        var off = cone * Math.sqrt(Math.random()), turn = Math.random() * 2 * Math.PI;
        dir.addScaledVector(right, off * Math.cos(turn)).addScaledVector(up, off * Math.sin(turn)).normalize();
      }
      ray.ray.set(from, dir);
      flyingBullet = true;
      var shot1 = trace(held, pose, range);
      flyingBullet = false;
      shots.push(shot1);
      if (!victimRoot && shot1.hit && shot1.hit.tag.kind === 'person' &&
          !shot1.hit.tag.root.userData.lanSeat) victimRoot = shot1.hit.tag.root;
    }
    if (ownCar) ownCar.userData.ownPlayer = false;

    if (RC.crewThreats) {
      /* Include an untagged stop (walls, terrain). Only a clear ray
         continues beyond the map. */
      var first = shots[0];
      RC.crewThreats.record(RC.player, first.origin,
        first.impact ? first.impact.point : first.ray.at(2000, new THREE.Vector3()), victimRoot);
    }
    var shot = reportShooting(shotAt, victimRoot);
    var result = {
      fired: true, reason: null, hit: null, effect: 'none',
      blocked: !!(drive && drive.blocked),
      witnesses: shot.witnesses, star: shot.star
    };
    if (RC.lan && RC.lan.id && RC.lanCombat) RC.lanCombat.fired(kind || 'pistol', shots);
    var struck = false;
    shots.forEach(function (s) {
      var hit = s.hit;
      if (!hit) return;
      if (hit.tag.kind === 'person' && hit.tag.root.userData.lanSeat) {
        spawnBlood(hit.point, hit.tag.root, s.dir);
        result.hit = 'person';
      } else if (hit.tag.kind === 'person' && hostDecides(hit.tag.root)) {
        spawnBlood(hit.point, hit.tag.root, s.dir);
        result.hit = 'person';
        if (reportOnce(hit.tag.root, s.origin)) result.star = true;
      } else if (hit.tag.kind === 'person' && RC.lanWounds &&
          RC.lanWounds.guard(hit.tag.root, s.origin, hit, pelletPower(long))) {
        spawnBlood(hit.point, hit.tag.root, s.dir);
        result.hit = 'person';
        if (reportOnce(hit.tag.root, s.origin)) result.star = true;
      } else if (hit.tag.kind === 'person') {
        var root = hit.tag.root, lying = !!root.userData.shotDown;
        var report = woundPerson(root, s.origin, hit, pelletPower(long));
        if (!result.wound) result.wound = report;
        var fell = RC.npcWounds.strike(root, report);
        spawnBlood(hit.point, root, s.dir);
        if (!lying) {
          state.lastHit = 'person';
          result.hit = 'person';
          if (fell) result.effect = 'fall';
          else if (result.effect !== 'fall') result.effect = 'wound';
          if (reportOnce(root, s.origin)) result.star = true;
        } else if (result.effect !== 'fall') {
          result.hit = 'person';
          result.effect = 'already-down';
        }
      } else if (hit.tag.kind === 'aircraft') {
        spawnSpark(hit.point, hit.normal);
        if (!struck) playImpact();
        struck = true;
        RC.airPursuit.damage(long ? long.damage : SHOT_DAMAGE);
        state.lastHit = 'aircraft';
        if (result.hit !== 'person') { result.hit = 'aircraft'; result.effect = 'spark'; }
      } else if (hit.tag.kind === 'car' || hit.tag.kind === 'prop') {
        /* The ballistic burst replaces the round glow on car hits, never
           stacks on it; the decal stays the fallback when the spark module
           is absent and the only effect for props. */
        if (hit.tag.kind === 'car' && RC.impactSpark &&
            typeof RC.impactSpark.spawn === 'function') {
          RC.impactSpark.spawn(hit.point, hit.normal);
        } else {
          spawnSpark(hit.point, hit.normal);
        }
        if (!struck) playImpact();
        struck = true;
        if (hit.tag.kind === 'car' && RC.car && RC.car.health &&
            typeof RC.car.health.damage === 'function') {
          RC.car.health.damage(hit.tag.root, long ? long.damage : SHOT_DAMAGE, null, hit.point);
        }
        state.lastHit = hit.tag.kind;
        if (result.hit !== 'person') {
          result.hit = hit.tag.kind;
          result.effect = 'spark';
        }
      }
    });
    return result;
  }

  /* Where one bullet along the shared ray stops, and what that is. */
  function trace(held, pose, range) {
    var origin = ray.ray.origin.clone();
    var dir = ray.ray.direction.clone();
    var impact = firstImpact(ray);
    if (impact && impact.point.distanceTo(origin) > range) impact = null;
    if (held) {
      /* The eye chooses the target. Check even the length of the arm:
         the barrel may already protrude through a closed door. */
      var target = impact ? impact.point : ray.ray.at(2000, new THREE.Vector3());
      var muzzle = held.userData.muzzle.getWorldPosition(new THREE.Vector3());
      var pos = RC.player.state.pos;
      var chest = pose && pose.active ? pose.chest(new THREE.Vector3()) :
        new THREE.Vector3(pos.x, 1.4 + (RC.homes ? RC.homes.height() : 0), pos.z);
      var path = new THREE.Raycaster(chest, muzzle.clone().sub(chest).normalize(),
        0, chest.distanceTo(muzzle));
      path.camera = camera;  /* sprites face the viewing camera */
      var block;
      if (pose && pose.active) {
        var base = new THREE.Vector3(pos.x, chest.y, pos.z);
        var reach = new THREE.Raycaster(base, chest.clone().sub(base).normalize(), 0, base.distanceTo(chest));
        reach.camera = camera;
        block = firstImpact(reach);
        if (block) path = reach;
      }
      if (!block) block = firstImpact(path);
      if (!block) {
        path.set(muzzle, target.clone().sub(muzzle).normalize());
        path.far = muzzle.distanceTo(target);
        block = firstImpact(path);
      }
      origin = path.ray.origin;
      dir = path.ray.direction;
      impact = block || impact;
    }
    var hit = null;
    if (impact) {
      var obj = impact.object;
      var tag = tagOf(obj);
      if (tag) {
        var normal = new THREE.Vector3(0, 1, 0);
        if (impact.face) {
          normal.copy(impact.face.normal)
            .transformDirection(obj.matrixWorld);
        }
        hit = { tag: tag, point: impact.point, normal: normal, object: obj, face: impact.face };
      }
    }

    return { origin: origin, dir: dir, impact: impact, hit: hit, ray: new THREE.Ray(origin, dir) };
  }

  /* what a shot left going: sparks and blood fade, the struck tip over */
  function stepEffects(dt) {
    for (var i = effects.length - 1; i >= 0; i--) {
      var e = effects[i];
      e.t -= dt;
      if (e.kind === 'spark') {
        e.mesh.material.opacity = 0.95 * Math.max(0, e.t / e.dur);
      } else if (e.kind === 'bloodSpray') {
        var bk = Math.max(0, e.t / e.dur);
        e.mesh.material.opacity = 0.95 * bk;
        e.mesh.scale.setScalar(0.3 + 0.5 * (1 - bk));
      } else if (e.kind === 'bloodSplat') {
        if (e.root) {
          e.root.updateMatrixWorld();
          e.mesh.position.copy(e.local).applyMatrix4(e.root.matrixWorld);
        }
        e.mesh.material.opacity = Math.min(1, e.t / 0.6);
      } else if (e.kind === 'bloodPool') {
        var age = e.dur - e.t;
        e.mesh.material.opacity =
          0.9 * Math.max(0, Math.min(1, age / 0.5)) * Math.min(1, e.t / 4);
      } else if (e.kind === 'fall' && !e.root.userData.limp) {
        e.angle = Math.min(FALL_ANGLE, e.angle + FALL_ANGLE * (dt / e.dur));
        var delta = e.angle - e.applied;
        if (delta > 0) {
          e.root.rotateOnWorldAxis(e.axis, delta);
          e.applied = e.angle;
        }
      }
      if (e.t <= 0) {
        if (e.kind === 'spark' && scene) {
          scene.remove(e.mesh);
          e.mesh.geometry.dispose();
          e.mesh.material.dispose();
        } else if ((e.kind === 'bloodSpray' || e.kind === 'bloodSplat') && scene) {
          /* sprite geometry is shared by every sprite - never dispose it */
          scene.remove(e.mesh);
          e.mesh.material.dispose();
        } else if (e.kind === 'bloodPool' && scene) {
          scene.remove(e.mesh);
          e.mesh.geometry.dispose();
          e.mesh.material.dispose();
        }
        effects.splice(i, 1);
      }
    }
  }

  function update(dt) {
    if (!(dt > 0)) return;
    /* nothing pressed before or during custody may fire after it */
    var disarmed = !!(RC.arrest && RC.arrest.disarmed);
    if (disarmed !== lastDisarmed) { lastDisarmed = disarmed; clearActions(); }
    if (lastFoot !== (RC.player.state.mode === 'foot') || lastAllowed !== canAct()) syncButton();
    settle(dt);
    if (!state.soundReady) decodeGunshot();  /* retry until the context exists */

    /* Aim state, recomputed every frame so it cannot stick: on foot,
       pistol equipped, playing, no card up, and the aim input held
       (right mouse) or toggled (phone Aim button). Entering a car, a
       card or the menu drops it. */
    var psAim = RC.player && RC.player.state;
    var onFootAim = !!(psAim && psAim.mode === 'foot');
    var appSt = (RC.app && typeof RC.app.getState === 'function') ?
      RC.app.getState() : 'play';
    if (psAim && RC.player.down) onFootAim = false;
    if (!onFootAim || !state.equipped || appSt !== 'play') aimToggle = false;
    state.aiming = canAim() && (aimHeld || aimToggle);
    syncAimLock();

    /* fresh car tags before the fire poll below; the world group is
       static within a round, so its scan runs twice a second */
    tagMovingCars();
    worldTagT -= dt;
    if (worldTagT <= 0) { worldTagT = 0.5; tagWorldCars(); }

    var down = fireKeyDown();
    /* a press that closed a card is not a shot: the keyup listener
       clears the hold on release; the poll is the safety for a missed
       keyup (window blur) */
    if (fireHoldUntilRelease && !down) fireHoldUntilRelease = false;
    /* at the wheel Space is the handbrake, in a tank it works the big gun
       (tank-drive.js): neither is a shot, not even when still held on
       getting out */
    if (RC.player.state.mode === 'driving' || RC.player.state.mode === 'tank') {
      fireLatched = false;
      if (down) fireHoldUntilRelease = true;
    }
    var long = longGun(), auto = long && long.auto;
    if (!auto) triggerAt = null;
    if (!fireHoldUntilRelease && ((down && (auto || !prevFireDown)) || fireLatched)) fireInput();
    else if (triggerAt) fireInput(triggerAt.x, triggerAt.y);      /* mouse or button held */
    prevFireDown = down;
    fireLatched = false;

    /* reload on R: polled edge plus the keydown latch, so a quick tap
       between two frames is not lost at low frame rates */
    var reloadDown = actionDown('reload');
    if (canAct() && ((reloadDown && !prevReloadDown) || reloadLatched)) {
      if (combat.unarmed) combat.attack('kick');
      else startReload();
    }
    prevReloadDown = reloadDown;
    reloadLatched = false;

    if (ammo && ammo.reloading) {
      ammo.reloadT -= dt;
      if (ammo.reloadT <= 0) {
        var d = ammoData() || {};
        var size = typeof d.magSize === 'number' ? d.magSize : 12;
        var move = Math.min(size - ammo.mag, ammo.reserve);
        ammo.mag += move;
        ammo.reserve -= move;
        ammo.reloading = false;
        ammo.reloadT = 0;
      }
    }

    /* interact on E: corner-shop restock, same latch as reload */
    var interactDown = actionDown('interact');
    if ((interactDown && !prevInteractDown) || interactLatched) tryShopRestock();
    prevInteractDown = interactDown;
    interactLatched = false;

    if (RC.ammoCaches) RC.ammoCaches.update(dt, scene);
    if (RC.hostSpawn) RC.hostSpawn.update(dt, scene);
    var guns = RC.extraWeapons;
    if (guns) {
      guns.update(dt, inHand());
      var found = guns.pickups(dt, scene, RC.player.state);
      if (found) {
        clickSound();
        syncButton();
        if (RC.hud) RC.hud.flash(guns.collected(found));
      }
    }
    updatePickups(dt, playerPos());
    buildStands();
    updateHeavy(dt);

    if (flash && flash.t > 0) {
      /* a slow frame must not use up the flash before it was drawn once */
      flash.t -= flash.unseen ? 0 : dt;
      flash.unseen = false;
      var k = Math.max(0, flash.t / FLASH_TIME);
      if (flash.held) {
        /* put away, swapped or let go of: no light stays behind */
        if (flash.held !== (RC.driveBy && RC.driveBy.gun() || RC.player.heldPistol)) {
          flash.t = k = 0;
          flash.unseen = false;
        }
        flash.held.userData.muzzle.getWorldPosition(flash.light.position);
        flash.held.userData.flash.material.opacity = k;
      } else {
        flash.mesh.material.opacity = 0.95 * k;
      }
      flash.light.intensity = 2.2 * k;
      if (flash.t <= 0) {
        if (flash.held) flash.held.userData.flash.visible = false;
        flash.held = null;
        flash.unseen = false;
        flash.mesh.visible = false;
        flash.light.intensity = 0;
      }
    }
    stepEffects(dt);
    if (RC.impactSpark && typeof RC.impactSpark.update === 'function') {
      RC.impactSpark.update(dt);
    }
    syncButton();  /* story cards come and go within play */
  }

  function equip(options) {
    discover(options);
    if (RC.crewThreats) RC.crewThreats.clear();
    /* Fixed pool at init: the muzzle flash lamp joins the scene here,
       at intensity 0, never on the first shot. Adding a light at runtime
       rebuilds every lit shader (~30 programs, a visible freeze), so the
       light count must never change mid-game. ensureFlash is idempotent. */
    ensureFlash();
    emptyHeavy();
    undrop();
    tagMovingCars();
    worldTagT = 0;  /* the first update frame scans the world group */
    initAmmo();
    buildPickups();
    /* a new round starts clean: no blood from the last one */
    for (var i = 0; i < effects.length; i++) {
      if (/^blood/.test(effects[i].kind)) effects[i].t = 0;
    }
    state.equipped = true;
    combat.init();
    bindPointer();
    bindKeyLatch();
    buildFireButton();
    buildAimButton();
    decodeGunshot();
    syncButton();
    return state;
  }

  /* Page-load hook: app.js init calls this before the first rendered
     frame, so the muzzle flash lamp is in the scene from the start and
     no runtime light-count change ever rebuilds shaders - not at round
     start, not at the first shot. */
  function preloadLamp() {
    discover();
    ensureFlash();
  }

  return {
    flashTexture: flashTexture,   /* a soft round flame, for a sprite */
    equip: equip,
    preloadLamp: preloadLamp,
    update: update,
    fire: fire,
    playGunshot: playGunshot,
    coverCandidates: coverCandidates,
    policeCover: policeCover,
    shellMeets: shellMeets,
    shellStrike: shellStrike,
    knock: knock,
    shot: shot,
    strikeAt: strikeAt,
    drop: drop,
    woundSpot: woundSpot,
    heard: heard,
    impact: impact,
    ghostThrow: ghostThrow,
    ghostGone: ghostGone,
    wounded: wounded,
    exposed: exposed,
    policeShot: policeShot,
    crewShot: crewShot,
    fell: function (root, dir, report) { return startFall(root, dir, report); },
    stepEffects: stepEffects,      /* a city's server, which runs no update() */
    state: state,
    ammoState: ammoState,
    get heldGun() { return gunInHand; },
    get shotAgeMs() { return nowMs() - lastFireAt; },
    addReserve: addReserve,
    addAmmo: addAmmo,
    ammoRoom: ammoRoom,
    restock: restock,
    payFine: payFine,
    drop: drop,
    pickUp: pickUp,
    get pickupInReach() { return inReach(); },
    syncButton: syncButton,
    canAct: canAct,
    carried: carriedOf,
    giveWarhead: giveWarhead,
    takeWarhead: takeWarhead,
    found: function (kind) { return !!found[kind]; },
    grantAll: grantAll,
    registerInventoryItem: registerInventoryItem,
    /* for a LAN game (lan/state.js): seconds each spot stays taken */
    spots: function () {
      if (!pickupsBuilt || !stands.length) return [];
      return pickups.map(function (p) { return p.active ? 0 : p.timer; })
        .concat(stands.map(function (s) { return Math.max(0, s.wait || 0); }));
    },
    handOver: grantSpot,
    takeSpots: function (left) {
      if (!pickupsBuilt || !stands.length || left.length !== pickups.length + stands.length) return;
      left.forEach(function (wait, i) {
        var p = pickups[i], s = stands[i - pickups.length];
        if (wait <= 0) {
          if (!cityStocks()) return;
          if (p) { p.active = p.mesh.visible = true; p.timer = 0; }
          else if (s) { s.wait = 0; s.mesh.visible = true; }
          return;
        }
        if (p && p.active) {
          p.active = p.mesh.visible = false;
          p.timer = wait;
        } else if (s && !(s.wait > 0)) {
          s.wait = wait;
          s.mesh.visible = false;
        }
      });
    },
    /* where one of the heavy ones lies, once it is set out */
    stand: function (kind) {
      var s = stands.filter(function (o) { return o.kind === kind; })[0];
      return s ? s.mesh.position : null;
    },
    poseHeavy: poseHeavy,
    cancelFire: cancelFire,
    playerBlastHarm: playerBlastHarm,
    crimeWitnesses: contextPayload,
    reportPersonHarm: reportPersonHarm
  };
})();
