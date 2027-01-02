/* Real Car — js/player.js: the on-foot player character.
 *
 * RC.player = { init(), enter(), exit(), update(dt), state, reset() }
 *
 * init() is the shell seam (app.js calls it at startup and at every
 * round start): it registers the enter/exit listener and puts the
 * player in the driving seat — rounds start in the car.
 *
 * An on-foot controller for the teen of the intro story: walk and
 * run anywhere on the map, enter the nearest car within about 3 m,
 * exit anywhere (the car stays where it stands), and take parked or
 * moving cars, reporting the theft to the police wanted level.
 *
 * Consumed by the shell wiring (js/app.js loop, camera and HUD seams
 * are wired separately): update(dt) is called every frame in both
 * modes; while state.mode is 'foot' the module moves the character and
 * chases the camera itself, while 'driving' the shell keeps driving
 * RC.car and this module only mirrors state and watches the exit key.
 *
 * Consumes (all read-only, guarded): RC.core.scene / RC.core.input,
 * RC.car (reset, state, mesh), RC.camera (update, snap, setMode, getMode),
 * RC.models.characters.pedestrian, RC.data.inputMap, RC.data.parkedCars
 * (list), RC.traffic.vehicles, RC.police.report / state.
 *
 * Modes: state.mode is 'foot' or 'driving'. state.pos is a THREE.Vector3
 * that always holds the player position (the character on foot, the car
 * when driving), with state.heading and state.speed (m/s) mirrored from
 * whichever is active, so consumers read one place. state.car describes
 * the driven car while driving: { kind: 'own' | 'parked' | 'traffic',
 * mesh, entry? } — mesh is the visual mesh being driven (his own car,
 * or the taken world mesh) — or null on foot.
 *
 * Enter rules: the nearest car within ENTER_RADIUS wins — the player's
 * own car (no crime), a world parked car (carTheft reported through
 * RC.police.report per RC.data.police), a car he took earlier and left
 * standing, or a moving traffic car (carJacking reported; the driver
 * flees on foot). Taking a foreign car keeps THAT car's own mesh and
 * colour: the taken mesh is synced to the driving state each frame
 * while RC.car (the physics body) sits at its pose with its own mesh
 * hidden, and the car he left behind keeps standing where he left it
 * (a standing twin built from the same model factory). A taken parked
 * spot is consumed — walking back to the empty place offers no car.
 * Exit is refused while the car is still moving fast. reset() puts
 * the player, the mode, taken cars and fleeing drivers back.
 *
 * Casting: the player is a teen, old enough to drive — a figure built
 * from the packed pedestrian (never the dad model, who exists only
 * seated, and never the unvetted kid models). The packed mesh is one
 * merged geometry welded at every hinge, so cutting it into parts
 * tears the welds open when a limb swings. The figure keeps the mesh
 * whole and bends it instead: a skinned mesh with bones at the hips,
 * knees, shoulders and elbows, weights blending smoothly over a band
 * around each hinge — the packed geometry, material and vetted face stay
 * untouched, and a welded vertex moves once, so no seam can open.
 * Background pedestrians stay packed. If the character models are
 * absent the figure is a clearly named capsule placeholder. The figure carries a soft contact shadow
 * blob that follows it: the sun shadow map is too coarse for a child's
 * limbs, so without it he looks pasted onto the road.
 *
 * Input: movement reads RC.core.input.state() (WASD/arrows and the HUD
 * touch pedals together); he walks, Shift runs; enter/exit
 * come from a keydown listener on the inputMap enterExit key (guarded
 * to the play state) and from the module's own touch button placed on
 * the inputMap enterExitButton rect, shown on phone/coarse pointers
 * only, like the HUD touch controls. KeyE is deliberately not used:
 * the merged weapons module owns it as the shop interact key.
 *
 * Conventions: classic script, self-registers on window.RC, THREE and
 * DOM touched only inside function bodies, file:// safe, no external
 * assets. Meters, +Y up, north = -Z; figures face -Z at rotation 0.
 */
window.RC = window.RC || {};
RC.player = (function () {
  'use strict';

  var WALK_SPEED = 2.0;        /* m/s default gait, a brisk walk */
  var RUN_SPEED = 6.5;         /* m/s with Shift held, a sprint */
  var CAMERA_TRAIL = 0.6;       /* rad/s the camera swings after him at most */
  var BACK_SPEED = 1.2;        /* m/s walking backwards */
  var AIM_TURN = 10;          /* rad/s he turns onto the aim line while aiming */
  var ENTER_RADIUS = 3;        /* m, nearest car enter range */
  var CAR_HALF_WIDTH = 0.9;    /* m */
  var BODY_RADIUS = 0.3;       /* m he keeps from a wall */
  var WALL_CUTS = [0.5, 1, 1.5]; /* m above the ground where walls stop him */
  var WALLED = { hospital: 1, shop: 1, blueHouse: 1, station: 1, clinic: 1, house: 1,
    airportHangar: 1, 'airport-terminal': 1, 'control-tower': 1, 'cash-and-carry': 1,
    'town-garage': 1, barn: 1, silo: 1, helicopter: 1 };
  var EXIT_SIDE = 1.3;         /* m, step out to the driver (left) side */
  var KID_HEIGHT = 1.68;       /* m, casting: the player is a teen */
  var BOUNDS = 1150;           /* m, stay within the ground extents */
  var FLEE_SPEED = 3.6;        /* m/s, a jacked driver running away */
  var FLEE_TIME = 6;           /* s a fleeing driver stays visible */
  var EXIT_MAX_SPEED = 1.2;    /* m/s — step out only when nearly still */
  var HOLD = 250;              /* ms: a longer press stops the car first */
  var STOPPED = 0.2;           /* m/s */
  var FOOT_GROUND_LERP = 14;   /* 1/s — stand on the ground over a few frames */

  var scene = null;
  var figure = null;
  var contactShadow = null;
  var touchBtn = null;
  var walk = null;             /* his walk (gait.js), with the rig */
  var climb = null;            /* his legs on and off a bed (bed-step.js) */
  var twist = 0;               /* rad his shoulders are turned for a tight gap */
  var footY = 0;               /* eased ground height under his feet */
  var faceYaw = null;           /* the line he faces while aiming or guarding */
  var faced = false;            /* he is on it: his body follows it exactly */
  var steered = null;           /* the direction held, and the view it was pressed in */
  var fleers = [];
  var props = [];               /* static enterable cars he left standing */
  var consumed = {};            /* parked entry key -> { mesh, entry } */
  var ownStanding = true;       /* his own car stands as RC.car.mesh */
  var modeBeforeExit = 'chase'; /* camera mode kept across exit() -> enter() */

  var fall = null;              /* while an explosion has him off his feet */

  var state = {
    mode: 'foot',              /* 'foot' | 'driving' */
    pos: null,                 /* THREE.Vector3, always the player position */
    heading: 0,
    speed: 0,                  /* m/s, signed */
    running: false,
    car: null                  /* { kind, ... } while driving, else null */
  };

  var buildings = null;        /* what stops him on foot, collected on the first step */

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function inputMap() {
    return (RC.data && RC.data.inputMap) || {};
  }

  function enterKeys() {
    /* the inputMap enterExit binding; KeyE is already the shop interact
       key in the merged weapons module, so it stays untouched here */
    return (inputMap().keys && inputMap().keys.enterExit) || ['KeyF'];
  }

  /* ---------- contact shadow ----------
   The sun shadow map is ~0.13 m per texel, far coarser than a
   child's limbs, so his cast shadow washes out and he looks pasted
   onto the road. A soft blob under the figure grounds him anywhere,
   including beyond the shadow camera's reach. */

  var blobTex = null;

  function contactTexture() {
    if (blobTex) return blobTex;
    if (typeof document === 'undefined' || typeof THREE === 'undefined') {
      return null;
    }
    /* same recipe as the car model's own contact shadow */
    var c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    var g = c.getContext('2d');
    if (!g) return null;
    var grad = g.createRadialGradient(64, 64, 8, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,0.55)');
    grad.addColorStop(0.6, 'rgba(0,0,0,0.32)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    blobTex = new THREE.CanvasTexture(c);
    if (THREE.SRGBColorSpace) blobTex.colorSpace = THREE.SRGBColorSpace;
    return blobTex;
  }

  function makeContactShadow(size) {
    var tex = contactTexture();
    if (!tex) return null;
    /* same recipe as the pedestrians' contact patches: the geometry
       lies flat and is offset in depth, so the patch never z-fights
       the pavement it rests on */
    var geo = new THREE.PlaneGeometry(size, size);
    geo.rotateX(-Math.PI / 2);
    var m = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -8
      }));
    m.name = 'player-contact-shadow';
    m.renderOrder = 1;
    m.frustumCulled = false;
    m.raycast = function () {};
    return m;
  }

  /* on a bed, or about to step on or off one: way is 1 ahead, -1 back */
  function onBed(x, z, heading, way) {
    var on = groundAt(x, z), reach = 0.35 * way;
    var next = groundAt(x - Math.sin(heading) * reach, z - Math.cos(heading) * reach);
    var floor = RC.homes.active.shell.userData.floorY + RC.homes.height();
    return Math.abs(next - on) > 0.15 || on - floor > 0.2;
  }

  function levelAt(x, z) {
    var y = groundAt(x, z);
    return Math.abs(y - footY) > 0.04 ? footY : y;
  }

  /* Ground height under a point, reusing the car's kerb query
     (RC.car.groundHeight) instead of duplicating the raycast. */
  function groundAt(x, z) {
    var ward = RC.hospitalFloors ? RC.hospitalFloors.floorAt(x, z) : null;
    if (ward !== null) return ward;
    /* floors, porches and doorsteps of the homes */
    var floor = RC.homes ? RC.homes.floorAt(x, z) : null;
    if (floor !== null) return floor;
    var barn = RC.farm ? RC.farm.floorAt(x, z) : null;
    if (barn !== null) return barn;
    if (RC.car && typeof RC.car.groundHeight === 'function') {
      try {
        return RC.car.groundHeight(x, z) || 0;
      } catch (e) {
        return 0;
      }
    }
    return 0;
  }

  /* ---------- walls ---------- */

  /* Buildings are cut at knee, waist and chest height the first time he
     comes near one, so he stops at what stands there: walls, posts and
     closed doors, not at the edge of a roof. Each cut is a line on the
     ground { ax, az, bx, bz, nx, nz }, n pointing out of the wall. */
  function cutWalls(building) {
    var lines = [], seen = {};
    var p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    var side = new THREE.Vector3(), edge = new THREE.Vector3();
    building.updateWorldMatrix(true, true);
    (building.isLOD ? building.levels[0].object : building).traverse(function (o) {
      if (o.userData.lightOverlay || o.userData.slidingPane) return;
      if (!o.isMesh || !o.geometry.attributes.position) return;
      if (!o.isInstancedMesh) return cutMesh(o, o.matrixWorld);
      var matrix = new THREE.Matrix4();
      for (var n = 0; n < o.count; n++) {
        o.getMatrixAt(n, matrix);
        cutMesh(o, matrix.premultiply(o.matrixWorld));
      }
    });
    function cutMesh(o, matrix) {
      var at = o.geometry.attributes.position, index = o.geometry.index;
      var count = index ? index.count : at.count;
      var both = o.material.side === THREE.DoubleSide;
      for (var i = 0; i + 2 < count; i += 3) {
        for (var k = 0; k < 3; k++) {
          p[k].fromBufferAttribute(at, index ? index.getX(i + k) : i + k).applyMatrix4(matrix);
        }
        side.subVectors(p[1], p[0]).cross(edge.subVectors(p[2], p[0]));
        var flat = Math.hypot(side.x, side.z);
        if (!(flat > 1e-9)) continue;
        WALL_CUTS.forEach(function (y) {
          var ends = [];
          for (var k = 0; k < 3; k++) {
            var a = p[k], b = p[(k + 1) % 3];
            if ((a.y > y) === (b.y > y)) continue;
            var t = (y - a.y) / (b.y - a.y);
            ends.push(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
          }
          if (ends.length < 4) return;
          var line = ends.concat(side.x / flat, side.z / flat);
          var key = line.map(function (v) { return Math.round(v * 100); }).join();
          if (seen[key]) return;
          seen[key] = true;
          var cut = { ax: line[0], az: line[1], bx: line[2], bz: line[3], nx: line[4], nz: line[5] };
          lines.push(cut);
          if (both) lines.push(Object.assign({}, cut, { nx: -cut.nx, nz: -cut.nz }));
        });
      }
    }

    return lines;
  }

  /* A damaged building stops him where it stops a car: at what stands and
     at the large rubble. He climbs over the rest and in through the gap. */
  function boxWalls(building, boxes) {
    var lines = [];
    building.updateWorldMatrix(true, false);
    boxes.forEach(function (b) {
      var c = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(function (s) {
        return building.localToWorld(new THREE.Vector3(b.x + s[0] * b.hx, 0, b.z + s[1] * b.hz));
      });
      var mid = building.localToWorld(new THREE.Vector3(b.x, 0, b.z));
      c.forEach(function (a, i) {
        var e = c[(i + 1) % 4];
        var nx = (a.x + e.x) / 2 - mid.x, nz = (a.z + e.z) / 2 - mid.z, long = Math.hypot(nx, nz) || 1;
        lines.push({ ax: a.x, az: a.z, bx: e.x, bz: e.z, nx: nx / long, nz: nz / long });
      });
    });
    return lines;
  }

  function wallsNear(x, z) {
    if (!buildings) {
      var world = scene && scene.getObjectByName('world');
      if (!world) return [];
      buildings = world.children.filter(function (o) {
        return (WALLED[o.name] || o.name === 'home' || o.userData.blocks) && o.userData.size;
      }).map(function (o) {
        var size = o.userData.size;
        return { mesh: o, reach: Math.hypot(size.x, size.z) / 2 + 3, lines: null };
      });
    }
    var near = [];
    buildings.forEach(function (b) {
      if (Math.hypot(b.mesh.position.x - x, b.mesh.position.z - z) > b.reach) return;
      var damage = RC.buildingDamage;
      /* a whole house with a floor plan is RC.homes' business: it has a way
         in. The bank keeps its own blocks, plan or no plan. */
      if ((b.mesh.name === 'home' || b.mesh.userData.plan && !b.mesh.userData.blocks) &&
          (!(damage && damage.fallen(b.mesh)) || RC.homes && RC.homes.open(b.mesh))) return;
      /* the bunker counts its doors, a house its damage */
      var stamp = b.mesh.userData.blockStamp || b.mesh.userData.damageStamp;
      /* and a farm its sliding doors */
      if (b.mesh.userData.doorStamp) stamp = stamp + ' doors ' + b.mesh.userData.doorStamp;
      if (b.stamp !== stamp) {
        b.stamp = stamp;
        b.lines = null;
      }
      var ruined = b.mesh.userData.blocks || (damage && damage.footprint(b.mesh));
      b.lines = b.lines || (ruined ? boxWalls(b.mesh, ruined) : cutWalls(b.mesh));
      b.lines.forEach(function (l) {
        if (Math.min(l.ax, l.bx) < x + 1 && Math.max(l.ax, l.bx) > x - 1 &&
            Math.min(l.az, l.bz) < z + 1 && Math.max(l.az, l.bz) > z - 1) near.push(l);
      });
    });
    /* and round the fallen slabs too high to climb: each side faces out */
    if (RC.structuralDebris) RC.structuralDebris.near(x, z, 1).forEach(function (q) {
      near.push({ ax: q.x0, az: q.z0, bx: q.x1, bz: q.z0, nx: 0, nz: -1 },
        { ax: q.x1, az: q.z1, bx: q.x0, bz: q.z1, nx: 0, nz: 1 },
        { ax: q.x0, az: q.z1, bx: q.x0, bz: q.z0, nx: -1, nz: 0 },
        { ax: q.x1, az: q.z0, bx: q.x1, bz: q.z1, nx: 1, nz: 0 });
    });
    return near;
  }

  /* Move (x, z) out to BODY_RADIUS from every wall whose outer side he
     came from; whoever stands inside a building can walk out of it.
     Returns how near the nearest of these walls still is. */
  function pushOut(lines, from, to) {
    var nearest = Infinity;
    lines.forEach(function (l) {
      if ((from.x - l.ax) * l.nx + (from.z - l.az) * l.nz < -1e-4) return;
      var ex = l.bx - l.ax, ez = l.bz - l.az;
      var t = clamp(((to.x - l.ax) * ex + (to.z - l.az) * ez) / (ex * ex + ez * ez || 1), 0, 1);
      var dx = to.x - l.ax - ex * t, dz = to.z - l.az - ez * t, d = Math.hypot(dx, dz);
      nearest = Math.min(nearest, d);
      if (d >= BODY_RADIUS) return;
      if (d < 1e-6) { dx = l.nx; dz = l.nz; }
      var push = BODY_RADIUS / (d < 1e-6 ? 1 : d) - (d < 1e-6 ? 0 : 1);
      to.x += dx * push;
      to.z += dz * push;
    });
    return nearest;
  }

  /* Work in the vehicle's frame. Remove just the overlap with the
     nearest face or corner, leaving the step along the door intact. */
  function slidePastCars(from, pos) {
    if (RC.homes && RC.homes.active || RC.hospitalFloors && RC.hospitalFloors.active) return;
    var hit = false;
    function slide(x, z, c, s, hx, hz, car) {
      if (fall) return;
      var dx = pos.x - x, dz = pos.z - z;
      var u = dx * c - dz * s, v = dx * s + dz * c;
      var a = hx - Math.abs(u), b = hz - Math.abs(v);
      if (a <= -BODY_RADIUS || b <= -BODY_RADIUS) return;
      var nx = u - clamp(u, -hx, hx), nz = v - clamp(v, -hz, hz);
      var d = Math.hypot(nx, nz);
      if (d >= BODY_RADIUS) return;
      if (d > 0) {
        nx *= (BODY_RADIUS - d) / d;
        nz *= (BODY_RADIUS - d) / d;
      } else {
        /* A vehicle can move over a stationary foot between updates. */
        if (a < b) nx = (u < 0 ? -1 : 1) * (a + BODY_RADIUS);
        else nz = (v < 0 ? -1 : 1) * (b + BODY_RADIUS);
      }
      var px = nx * c + nz * s, pz = -nx * s + nz * c;
      /* Only the vehicle's speed into the contact counts. Walking
         alongside passing traffic or into a parked car is not a hit. */
      if (car) {
        var vx = car.skid ? car.skid.vx : car.speed * car.fx;
        var vz = car.skid ? car.skid.vz : car.speed * car.fz;
        var impact = (vx * px + vz * pz) / Math.hypot(px, pz);
        if (impact >= 2.6) {
          knockDown(vx, vz, Math.min(1, impact / 14));
          if (RC.satnavHealth) RC.satnavHealth.hurt(impact * 4);
          return;
        }
      }
      pos.x += px;
      pos.z += pz;
      hit = true;
    }
    function vehicle(mesh, car) {
      if (!mesh || !mesh.visible || !mesh.parent) return;
      var p = mesh.position, size = mesh.userData.size;
      if (Math.abs(p.x - pos.x) > 12 || Math.abs(p.z - pos.z) > 12) return;
      var yaw = mesh.rotation.y, lie = RC.vehicleRoll.lie(mesh);
      var shift = lie ? lie.shift : 0;
      slide(p.x + Math.cos(yaw) * shift, p.z - Math.sin(yaw) * shift, Math.cos(yaw), Math.sin(yaw),
        lie ? lie.half : size ? size.x / 2 : 0.9, size ? size.z / 2 : 2.25, car);
    }
    function fleet(v) { vehicle(v.mesh, v); }
    /* A friend's car on the move first: the index below holds it as a
       plain solid, which would only nudge him aside. */
    if (RC.lanVehicles && RC.lan && RC.lan.id) RC.lanVehicles.moving(vehicle);
    /* The physics index includes parked cars and the mission ambulance.
       Cruisers on patrol travel with traffic, roadblocks do not. */
    RC.car.solidsNear(pos.x, pos.z, BODY_RADIUS).forEach(function (o) {
      if (o.obj && o.obj.userData.wheels !== undefined) vehicle(o.obj);
      /* a swimming pool stops cars; he walks into it. A shed's walls are
         RC.homes' business: it has a way in */
      else if (!o.obj && !o.key && !(o.door && o.door.swim)) slide(o.x, o.z, o.cos, o.sin, o.hx, o.hz);
    });
    if (ownStanding) vehicle(RC.car.mesh);
    props.forEach(function (p) { vehicle(p.mesh); });
    RC.traffic.vehicles.forEach(fleet);
    RC.traffic.wrecks.forEach(fleet);
    RC.police.roadblocks.forEach(fleet);
    RC.aircraftHulls.walk(pos, footY, slide);
    if (hit && !fall) stopAtWalls(from, pos);
  }

  /* One step from `from` to `pos` that ends at walls and inner columns;
     changes pos. */
  function stopAtWalls(from, pos) {
    walls(from, pos);
    if (RC.interiorColumns) RC.interiorColumns.push(pos);
  }

  /* ends at walls and slides along them; the four homes keep their own
     walls and doors */
  function walls(from, pos) {
    /* the hospital's stairs and upper floors, for him alone */
    if (pos === state.pos && RC.hospitalFloors && RC.hospitalFloors.move(from, pos)) return;
    /* the barn's stair and loft, for him alone */
    if (pos === state.pos && RC.farm && RC.farm.move(from, pos)) return;
    if (RC.homes) RC.homes.move(from, pos);
    if (RC.homes && RC.homes.active) return;
    var length = Math.hypot(pos.x - from.x, pos.z - from.z);
    var n = Math.max(1, Math.ceil(length / 0.1));
    var dx = (pos.x - from.x) / n, dz = (pos.z - from.z) / n;
    var at = { x: from.x, z: from.z }, hit = false;
    for (var i = 0; i < n; i++) {
      var lines = wallsNear(at.x, at.z);
      var to = { x: at.x + dx, z: at.z + dz };
      if (lines.length) {
        var before = pushOut(lines, at, { x: at.x, z: at.z }), room = 0;
        for (var pass = 0; pass < 4 && room < BODY_RADIUS - 0.005; pass++) {
          room = pushOut(lines, at, to);
          if (room < BODY_RADIUS) hit = true;
        }
        /* a gap too narrow for him: stay, unless this step leads out */
        if (room < BODY_RADIUS - 0.02 && room <= before) break;
      }
      at = to;
    }
    if (hit || i < n) {
      pos.x = at.x;
      pos.z = at.z;
    }
  }

  var peekDelay = 0;

  /* The way "ahead" points for a direction held. Where the camera stands
     aside from a post or a cupboard, it is the view on screen when the
     direction was pressed, and it stays that way until another one is: a
     camera moving by itself bends no walk. Turning the view by hand does. */
  function walkBasis(off, camLook, heading) {
    if (!camLook || typeof camLook.moveYaw !== 'number') return heading;
    if (!steered || Math.abs(Math.atan2(Math.sin(off - steered.off), Math.cos(off - steered.off))) > 0.35) {
      steered = { off: off, swing: camLook.swing || 0 };
    }
    return camLook.moveYaw + steered.swing;
  }

  function clearCrouch() {
    state.crouch = state.peek = false;
    state.lean = peekDelay = 0;
    if (crouch) crouch.stop();
  }

  function roomToRise(solids) {
    var top = RC.homes.ceiling();
    if (top != null && top < footY + 1.8) return false;
    var from = new THREE.Vector3(state.pos.x, footY + 0.85, state.pos.z);
    var to = from.clone();
    to.y = footY + 1.8;
    return !RC.weapons.policeCover(from, to, figure, false, false, solids);
  }

  function toggleCrouch() {
    if (!crouch || fall || state.mode !== 'foot') return;
    if (state.crouch && !roomToRise(RC.weapons.coverCandidates(state.pos, state.pos, 2))) return;
    state.crouch = !state.crouch;
    peekDelay = 0;
  }

  // Only rise for a nearby obstacle. Never attach movement to the wall.
  function peekOver(dt, aiming) {
    if (!state.crouch || !aiming) {
      state.peek = false;
      state.lean = peekDelay = 0;
      return;
    }
    peekDelay -= dt;
    if (peekDelay > 0) return;
    peekDelay = 0.1;
    var solids = RC.weapons.coverCandidates(state.pos, state.pos, 3);
    var from = new THREE.Vector3(state.pos.x, footY + 0.85, state.pos.z);
    var ahead = new THREE.Vector3(0, 0, -2).applyQuaternion(RC.camera.aimRotation());
    var side = new THREE.Vector3(-ahead.z, 0, ahead.x).normalize();
    function blocked(a, b) {
      return RC.weapons.policeCover(a, b, figure, false, false, solids);
    }
    state.peek = false;
    state.lean = 0;
    if (!blocked(from, from.clone().add(ahead))) return;
    var high = from.clone();
    high.y = footY + 1.4;
    if (roomToRise(solids) && !blocked(high, high.clone().add(ahead))) {
      state.peek = true;
      return;
    }
    for (var sign = 1; sign >= -1; sign -= 2) {
      var edge = from.clone().addScaledVector(side, sign * 0.39);
      if (!blocked(from, edge) && !blocked(edge, edge.clone().add(ahead))) {
        state.lean = sign;
        break;
      }
    }
  }

  function showHead(off) {
    if (rig && rig.body && RC.lanPassengerCamera) RC.lanPassengerCamera.head(rig, !!off);
  }

  function showFigure(on) {
    if (!on) clearCrouch();
    /* Every visible figure starts with its head; showDriver removes it
       again only while the real cockpit eye is inside that head. */
    if (on) showHead(false);
    if (figure) figure.visible = on;
    if (contactShadow) contactShadow.visible = on;
  }

  /* ---------- figure ----------
   The driver of js/models/characters.js, skinned there: one mesh with bones
   at the hips, knees, shoulders and elbows, so no seam can open. */

  var rig = null;   /* limb bones of the skinned player figure */
  var crouch = null;   /* models/player-crouch.js, over the walk */

  function meshOf(group) {
    var found = null;
    group.traverse(function (o) { if (o.isMesh && !found) found = o; });
    return found;
  }

  function smoothstep(a, b, x) {
    var t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }

  function buildFigure() {
    var packed = null;
    if (RC.models && RC.models.characters &&
        typeof RC.models.characters.pedestrian === 'function') {
      try { packed = RC.models.characters.driver() || RC.models.characters.pedestrian(0); } catch (e) { packed = null; }
    }
    if (packed) {
      var src = meshOf(packed);
      var rigged = null;
      if (src) {
        try { rigged = buildRigged(src); } catch (e) { rigged = null; }
      }
      if (rigged) return rigged;
      /* fall back to the whole packed figure (statue gait) */
      finishFigure(packed);
      return packed;
    }
    /* clearly flagged placeholder when no character model exists */
    var g = new THREE.Group();
    g.name = 'player-capsule-placeholder';
    var mat = new THREE.MeshStandardMaterial({ color: 0x5b6b7a, roughness: 0.9 });
    var body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.62, 4, 8), mat);
    body.position.y = 0.53;
    var head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 8), mat);
    head.position.y = 1.08;
    g.add(body);
    g.add(head);
    g.userData.size = { x: 0.44, z: 0.44, height: 1.22 };
    finishFigure(g);
    return g;
  }

  function buildRigged(src) {
    var made = RC.models.characters.skin(src, 'driver');
    if (!made) return null;
    made.skinned.name = 'player-body';
    made.skinned.frustumCulled = false;
    made.pivot.position.y = -made.minY;   /* packed mesh space is centred */
    var g = new THREE.Group();
    g.name = 'player-kid';
    g.add(made.pivot);
    g.userData.size = made.size;
    rig = made.rig;
    finishFigure(g);
    walk = RC.gait.make(rig, g);      /* it needs his final size */
    rig.gait = walk;
    climb = RC.models.bedStep && RC.models.bedStep.make(rig, g);
    crouch = RC.models.playerCrouch && RC.models.playerCrouch(rig, g);
    return g;
  }

  function finishFigure(g) {
    var height = (g.userData.size && g.userData.size.height) || 1.8;
    g.scale.setScalar(KID_HEIGHT / height);
    if (g.name !== 'player-capsule-placeholder') g.name = 'player-kid';
    g.traverse(function (o) {
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
    });
    rig = rig && g.name === 'player-kid' ? rig : null;
  }

  /* Home lamps are baked into the furnishings. Sum their directions at
     chest height for the moving player, using the same falloff and tint
     as interiors.js without adding scene lights or recompiling at doors. */
  var roomLight = { value: null };
  var localChest;

  function updateRoomLight() {
    var home = RC.homes && RC.homes.active;
    var phase = RC.daycycle && RC.daycycle.phase;
    var light = roomLight.value;
    light.w = 0;
    /* no daylight gets into the bunker: its lamps count by day too */
    var lamps = RC.armyBunker.lampsAt(state.pos);
    if (lamps) return sumLamps(light, lamps, state.pos, 1);
    if (!home || !phase) return;
    var night = (phase.from === 'night' ? 1 - phase.blend : 0) +
      (phase.to === 'night' ? phase.blend : 0);
    if (!night) return;

    var inside = home.inside;
    var p = inside.worldToLocal(localChest.copy(state.pos));
    p.y = 1.15;  /* lamps and chest both relative to the finished floor */
    var rooms = RC.homes.data(home).rooms, room, nearest = Infinity;
    for (var i = 0; i < rooms.length; i++) {
      var r = rooms[i];
      var d = Math.max(r.x0 - p.x, p.x - r.x1, 0) + Math.max(r.z0 - p.z, p.z - r.z1, 0);
      if (d < nearest) { room = r; nearest = d; }
    }
    light.set(0, 0.22, 0, 0);
    if (room && room.lamps) room.lamps.forEach(function (lamp) {
      var x = lamp.p[0] - p.x, y = lamp.p[1] - p.y, z = lamp.p[2] - p.z;
      var d2 = x * x + y * y + z * z;
      var scale = lamp.power / ((d2 + 0.6) * Math.sqrt(d2 + 0.01));
      light.x += x * scale;
      light.y += y * scale;
      light.z += z * scale;
    });
    /* Rotate the direction into world space before packing the blend in w. */
    light.applyMatrix4(inside.matrixWorld);
    light.w = night;
  }

  /* light gets the direction and strength of world lamps at the chest of
     whoever stands at feet, and the share of it in w */
  function sumLamps(light, lamps, feet, share) {
    light.set(0, 0.22, 0, 0);
    lamps.forEach(function (lamp) {
      var x = lamp.p[0] - feet.x, y = lamp.p[1] - 1.15, z = lamp.p[2] - feet.z;
      var d2 = x * x + y * y + z * z;
      var scale = lamp.power / ((d2 + 0.6) * Math.sqrt(d2 + 0.01));
      light.x += x * scale;
      light.y += y * scale;
      light.z += z * scale;
    });
    light.w = share;
  }

  /* Lights a figure by its own lamps: his, or those in light for somebody
     else, whose materials then need a name for their shader. */
  function lightFigure(mesh, light, shaderName) {
    if (!mesh.isMesh) return;
    if (!shaderName) light = roomLight;
    var materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    materials.forEach(function (mat) {
      if (!mat.isMeshStandardMaterial && !mat.isMeshLambertMaterial) return;
      if (mat.userData.lampLit) return;   /* two of his things share it */
      mat.userData.lampLit = true;
      var before = mat.onBeforeCompile;   /* the figure's own, characters.js */
      mat.onBeforeCompile = function (shader) {
        before.call(mat, shader);
        shader.uniforms.roomLight = light;
        shader.fragmentShader = 'uniform vec4 roomLight;\n' + shader.fragmentShader.replace(
          '#include <output_fragment>',
          'vec3 incident = mat3(viewMatrix) * roomLight.xyz;\n' +
          'float lampFacing = clamp(dot(normal, incident), -0.20, 0.80);\n' +
          'vec3 lamp = diffuseColor.rgb * vec3(1.12, 0.86, 0.58) * (0.33 + 0.80 * lampFacing);\n' +
          'outgoingLight = mix(outgoingLight, lamp, roomLight.w);\n' +
          '#include <output_fragment>');
      };
      if (shaderName) mat.customProgramCacheKey = function () { return shaderName + (mat.map ? '-map' : ''); };
    });
  }

  function ensureInit() {
    if (scene) return;
    scene = (RC.core && RC.core.scene) || null;
    if (!scene || typeof THREE === 'undefined') return;
    figure = buildFigure();
    roomLight.value = new THREE.Vector4(0, 0, 0, 0);
    localChest = new THREE.Vector3();
    figure.traverse(function (o) { lightFigure(o); });
    /* the shot ray skips his own figure and shadow (weapons.js
       underOwnPlayer): the aim camera sits behind him, so the center
       ray passes through his body */
    figure.userData.ownPlayer = true;
    if (!state.pos) {
      /* start on foot beside the driver door of the player car */
      var car = RC.car && RC.car.state;
      var cx = car && car.pos ? car.pos.x : 0;
      var cz = car && car.pos ? car.pos.z : 0;
      var h = car ? car.heading : 0;
      state.pos = new THREE.Vector3(
        cx - Math.cos(h) * EXIT_SIDE, 0, cz + Math.sin(h) * EXIT_SIDE);
      state.heading = h;
    }
    figure.position.copy(state.pos);
    figure.rotation.y = state.heading;
    scene.add(figure);
    contactShadow = makeContactShadow(0.9);
    if (contactShadow) {
      contactShadow.userData.ownPlayer = true;
      contactShadow.position.set(state.pos.x, 0.03, state.pos.z);
      scene.add(contactShadow);
    }
    buildTouchButton();
    /* enter/exit on keydown directly: a polled edge can miss a quick
       tap when the frame rate is low */
    window.addEventListener('keydown', function (e) {
      if (e.repeat) return;
      if (enterKeys().indexOf(e.code) === -1) return;
      var st = (RC.app && typeof RC.app.getState === 'function') ?
        RC.app.getState() : 'play';
      if (st !== 'play') return;
      /* one handler for every seat, so one press does one thing */
      if (RC.flight && RC.flight.active()) RC.flight.stepOut();
      else if (atWheel()) press();
      else act();
    });
    window.addEventListener('keyup', function (e) {
      if (enterKeys().indexOf(e.code) !== -1) release();
    });
    window.addEventListener('blur', function () { pressed = 0; });
  }

  /* ---- leaving a car: a tap jumps out, a hold stops it first ---- */

  var pressed = 0;       /* when the key or button went down at the wheel */
  var stopping = false;  /* a hold has been seen: braking to a halt */
  var bail = null;       /* { run, mesh, side, out } while he jumps */

  function atWheel() {
    return state.mode === 'driving' && !(RC.flight && RC.flight.active()) && !RC.vehicleEntry.active;
  }

  function press() {
    if (!stopping) pressed = performance.now();
  }

  function release() {
    if (!pressed) return;
    var held = performance.now() - pressed;
    pressed = 0;
    if (!atWheel() || RC.app.getState() !== 'play') return;
    if (held >= HOLD) stopping = true;
    else if (Math.abs(RC.car.state.speed) <= EXIT_MAX_SPEED) act();
    else jump();
  }

  /* a hold is latched as soon as it is long enough */
  function watchHold() {
    if (pressed && performance.now() - pressed >= HOLD) {
      pressed = 0;
      stopping = true;
    }
    if (stopping && Math.abs(RC.car.state.speed) <= STOPPED) {
      stopping = false;
      act();
    }
  }

  /* What the car gets from the pedals: his, or the brakes while stopping. */
  function pilot(input) {
    if (!stopping || state.mode !== 'driving') return input;
    var back = RC.car.state.speed < -STOPPED;
    return { steer: input.steer, throttle: back ? 1 : 0, brake: back ? 0 : 1 };
  }

  function carMesh() { return (state.car && state.car.mesh) || RC.car.mesh; }

  function firetruckCabin(mesh) {
    return mesh && RC.models && RC.models.firetruckCabin && RC.models.firetruckCabin.of(mesh);
  }

  function realCabin(mesh) {
    return firetruckCabin(mesh) || mesh && RC.models && RC.models.fleetCabins && RC.models.fleetCabins.of(mesh);
  }

  function fitCabin(mesh) {
    if (!mesh || !RC.models) return;
    if (mesh.name === 'fire-truck' && RC.models.firetruckCabin) RC.models.firetruckCabin.fit(mesh);
    else if (RC.models.fleetCabins) RC.models.fleetCabins.fit(mesh);
  }

  function jump() {
    if (RC.arrest.holding && !atFreeCruiser()) return;
    var mesh = carMesh(), body = rig && figure ? { rig: rig, figure: figure } : null;
    var h = RC.car.state.heading, v = RC.car.state.speed;
    var velocity = new THREE.Vector3(-Math.sin(h) * v, 0, -Math.cos(h) * v);
    var cockpit = RC.camera.getMode();
    RC.camera.setMode('chase');
    if (mesh !== RC.car.mesh) RC.car.mesh.visible = false;
    mesh.visible = true;
    mesh.position.copy(RC.car.state.pos);
    mesh.rotation.y = h;
    var run = body && !RC.vehicleRoll.lie(mesh) &&
      RC.bailout.start(mesh, body, { side: -1, velocity: velocity });
    if (!run) {   /* a bike has no door */
      RC.camera.setMode(cockpit);
      tell(isTouchDevice() ? 'Hold Exit to stop first' : 'Hold F to stop first');
      return;
    }
    showHead(false);
    clearCrouch();
    releaseGrip();
    RC.weapons.cancelFire();
    modeBeforeExit = cockpit;
    state.mode = 'bail';
    bail = { run: run, mesh: mesh, out: false, hurt: false };
    syncTouchButton(false);
  }

  /* He is off the seat: the car is left, and rolls on by itself. */
  function abandon(released) {
    var h = RC.car.state.heading, v = RC.car.state.speed, mesh = bail.mesh;
    var keep = modeBeforeExit;
    bail.out = true;
    state.mode = 'driving';
    RC.car.state.speed = 0;
    exit(released.side, { stand: { x: released.position.x, z: released.position.z }, out: 0 });
    state.mode = 'bail';
    modeBeforeExit = keep;
    RC.car.coast(mesh, -Math.sin(h) * v, -Math.cos(h) * v);
  }

  function updateBail(dt) {
    var driven = bail.mesh;
    if (!bail.out && driven !== RC.car.mesh) {
      driven.position.copy(RC.car.state.pos);
      driven.rotation.y = RC.car.state.heading;
    }
    var now = bail.run.update(dt);
    if (now.released && !bail.out) abandon(bail.run.release);
    if (!bail.out) {
      RC.camera.update(dt, RC.car.state);
      return;
    }
    state.pos.set(now.x, 0, now.z);
    state.heading = now.heading;
    state.speed = now.speed;
    footY = groundAt(now.x, now.z);
    RC.camera.update(dt, { pos: state.pos, heading: now.heading, speed: now.speed });
    /* what the road takes out of him, by how fast he meets it */
    if (now.phase === 'roll' && !bail.hurt) {
      bail.hurt = true;
      if (!(RC.cheats && RC.cheats.invincible)) {
        RC.satnavHealth.hurt(Math.max(0, now.speed - 4) * 3);
      }
    }
    if (bail && now.phase === 'done') endBail();
  }

  function endBail() {
    bail.run.stop();
    var out = bail.out;
    bail = null;
    if (!out) { state.mode = 'driving'; return; }
    state.mode = 'foot';
    state.speed = 0;
    showFigure(true);
    figure.position.set(state.pos.x, footY, state.pos.z);
    figure.rotation.set(0, state.heading, 0, 'XYZ');
    poseLimbs(0, 0, 0, 0, 0);
    syncTouchButton(false);
  }

  /* Blown up while he is still in his seat: he goes up with the car. */
  window.addEventListener('rc:vehicle-destroyed', function (e) {
    if (bail && !bail.out && e.detail.mesh === bail.mesh) endBail();
  });

  /* What the enter key and the phone button do right now: { text, run },
     or null on foot with nothing in reach. A door comes before a car. */
  function action() {
    if (state.mode === 'driving') return { text: 'Exit', run: exit };
    if (state.mode === 'passenger') {
      var air = RC.lanAircraft && RC.lanAircraft.riding !== null;
      return { text: 'Exit', run: air ? RC.lanAircraft.leave : RC.lanVehicles.leave };
    }
    if (state.mode === 'bail') return null;
    if (state.mode === 'tank') return { text: 'Exit', run: RC.tankDrive.leave };
    if (fall || !state.pos || (RC.flight && RC.flight.active())) return null;
    /* upstairs the ambulance below is out of reach */
    if (RC.hospitalFloors && RC.hospitalFloors.upstairs) return null;
    var cased = RC.warhead && RC.warhead.reach(state.pos);
    if (cased) return cased;
    var bunker = RC.armyBunker.action(state.pos);
    if (bunker) return bunker;
    if (RC.homes) {
      var door = RC.homes.action(state.pos);
      if (door || RC.homes.active && !carIndoors()) return door;
    }
    var farm = RC.farm && RC.farm.action(state.pos);
    if (farm) return farm;
    var steal = RC.tankEntry && RC.tankEntry.reach(state.pos);
    if (steal) return steal;
    var ride = RC.lanVehicles && RC.lanVehicles.reach(state.pos);
    if (ride) return ride;
    var armour = RC.tankDrive && RC.tankDrive.reach(state.pos);
    if (armour) return armour;
    var car = nearestCar();
    /* aircraft or car, whichever door is nearer: a car is measured from its
       middle, its doors are about half its width out from there */
    var air = RC.flight && RC.flight.reach();
    if (air && (!car || air.distance <= carDistance(car) - CAR_HALF_WIDTH)) {
      var craft = air.craft;
      return { text: 'Board', craft: craft, run: function () { RC.flight.board(); } };
    }
    return car ? { text: 'Enter', run: enter } : null;
  }

  function carDistance(c) {
    var at = c.prop ? c.prop.mesh.position : c.entry || c.vehicle || RC.car.mesh.position;
    var p = footPos();
    return Math.hypot(at.x - p.x, at.z - p.z);
  }

  /* why the door did not open: a key that does nothing reads as broken */
  function tell(why) {
    if (RC.hud && RC.hud.flash) RC.hud.flash(why);
  }

  /* His car broke into the room: it can be got into there. */
  function carIndoors() {
    return !!(RC.vehicleBreach && RC.car.mesh && RC.vehicleBreach.room(RC.car.mesh.position, 0, 0, 0));
  }

  /* the town says this one is ours: in, if we are still at it */
  function take(vehicle) {
    var c = state.mode === 'foot' && nearestCar();
    if (c && c.vehicle === vehicle) act();
  }

  function act() {
    if (RC.vehicleEntry.active || RC.tankEntry && RC.tankEntry.active ||
        RC.arrest.holding && !atFreeCruiser()) return;
    var a = action();
    if (!a) return;
    if (a.run !== enter && a.run !== exit) return a.run();
    var taking = a.run === enter;
    var c = taking ? nearestCar() : state.car;
    if (!c || !taking && Math.abs(RC.car.state.speed) > EXIT_MAX_SPEED) return;
    var vehicle = c.vehicle;
    if (vehicle && RC.police.contest(vehicle)) return tell(RC.police.refusal(vehicle));
    if (vehicle && Math.abs(vehicle.speed) > 2) return tell('Wait for it to stop');
    var mesh = c.mesh || (c.prop ? c.prop.mesh : vehicle ? vehicle.mesh :
      c.entry ? parkedMesh(c.entry) : RC.car.mesh);
    if (!mesh || RC.car.sliding(mesh)) return;
    if (taking && vehicle && RC.lanTrafficEntry && RC.lanTrafficEntry.needed(vehicle)) {
      return RC.lanTrafficEntry.ask(vehicle);
    }
    if (taking) fitCabin(mesh);
    /* a friend's copy may not have them drawn yet */
    if (taking && vehicle && vehicle.net) RC.vehicleCabins.board(mesh);
    var path = RC.vehicleEntry.opening(mesh, -1, taking ? state.pos : null);
    if (path === null || !rig) return a.run();  // bikes have no door
    if (!path) return tell('No room to open the door');
    clearCrouch();
    releaseGrip();
    RC.weapons.cancelFire();
    if (!taking) {
      RC.car.state.speed = 0;
      path.camera = RC.camera.getMode();
      RC.camera.setMode('chase');
      showHead(false);
      if (mesh !== RC.car.mesh) RC.car.mesh.visible = false;
      mesh.visible = true;
    }
    /* whoever drives from the seat gets in and out through his own eyes */
    path.eye = (taking ? modeBeforeExit : path.camera) === 'cockpit';
    if (taking) path.extract = RC.driverExtraction.plan(vehicle, mesh);
    RC.vehicleEntry.begin(path, vehicle, function (t) {
      if (taking) {
        footY = t.stand.y;
        enter(c, t);
      } else {
        exit(t.side, t);
        modeBeforeExit = t.camera;
      }
    });
    syncTouchButton(false);
  }

  /* Into and out of another player's car (lan/vehicles.js). */
  function ride() {
    clearCrouch();
    releaseGrip();
    RC.weapons.cancelFire();
    state.mode = 'passenger';
    state.car = null;
    state.speed = 0;
    showFigure(false);
    syncTouchButton({ text: 'Exit' });
  }

  function unride(pos, heading) {
    state.mode = 'foot';
    place(pos, heading);
    showFigure(true);
    if (figure) {
      figure.position.set(pos.x, footY, pos.z);
      figure.rotation.set(0, heading, 0);
    }
    if (contactShadow) contactShadow.position.set(pos.x, footY + 0.015, pos.z);
    syncTouchButton(false);
  }

  /* Into and out of the tank (tank-drive.js). His own car, if he stepped
     out of it, stays standing where it is. */
  function board(mesh) {
    if (state.mode === 'driving') exit();
    clearCrouch();
    releaseGrip();
    RC.weapons.cancelFire();
    state.mode = 'tank';
    state.car = { kind: 'tank', mesh: mesh };
    state.speed = 0;
    showFigure(false);
    syncTouchButton({ text: 'Exit' });
  }

  function alight(pos, heading) {
    state.mode = 'foot';
    state.car = null;
    place(pos, heading);
    showFigure(true);
    if (figure) {
      figure.position.set(pos.x, footY, pos.z);
      figure.rotation.set(0, heading, 0);
    }
    if (contactShadow) contactShadow.position.set(pos.x, footY + 0.015, pos.z);
    syncTouchButton(false);
  }

  /* Puts him down somewhere at once, the camera behind him. */
  function place(pos, heading) {
    state.pos.set(pos.x, state.pos.y, pos.z);
    state.heading = heading;
    state.speed = 0;
    faceYaw = null;
    footY = groundAt(pos.x, pos.z);
    if (RC.camera && typeof RC.camera.snap === 'function') {
      RC.camera.snap({ pos: state.pos, heading: heading, speed: 0 });
    }
  }

  /* ---------- touch button (inputMap enterExitButton rect) ---------- */

  function buildTouchButton() {
    if (touchBtn || typeof document === 'undefined') return;
    var rect = (inputMap().touch && inputMap().touch.enterExitButton) ||
      { x: 0.76, y: 0.44, w: 0.20, h: 0.12 };
    touchBtn = document.createElement('button');
    touchBtn.id = 'player-enter-exit';
    touchBtn.type = 'button';
    touchBtn.textContent = 'Enter';
    touchBtn.style.cssText = 'position:fixed;left:' + (rect.x * 100) + '%;top:' +
      (rect.y * 100) + '%;width:' + (rect.w * 100) + '%;height:' + (rect.h * 100) +
      '%;z-index:12;background:rgba(10,12,16,0.72);color:#f2f2ee;border:1px solid ' +
      'rgba(255,255,255,0.25);border-radius:10px;font:bold 16px sans-serif;' +
      'touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;';
    /* at the wheel the button is held or tapped like the key; its click
       is then already dealt with */
    var fingered = false;
    touchBtn.addEventListener('pointerdown', function () {
      fingered = atWheel() && RC.app.getState() === 'play';
      if (fingered) press();
    });
    touchBtn.addEventListener('pointerup', release);
    touchBtn.addEventListener('pointercancel', function () { pressed = 0; });
    touchBtn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    touchBtn.addEventListener('click', function () {
      var st = (RC.app && typeof RC.app.getState === 'function') ?
        RC.app.getState() : 'play';
      if (fingered) { fingered = false; return; }
      if (st !== 'play') return;
      act();
    });
    document.body.appendChild(touchBtn);
  }

  function syncTouchButton(act) {
    if (RC.homes) RC.homes.update();
    if (RC.farm) RC.farm.update();
    if (!touchBtn) return;
    /* the HUD shows its touch controls only on phone/coarse pointers
       (css media query); this button follows the same rule, and only
       while playing — it must not stick out behind the main menu */
    var st = (RC.app && typeof RC.app.getState === 'function') ?
      RC.app.getState() : 'play';
    /* an aircraft has its own named button (flight.js) */
    var show = !RC.vehicleEntry.active && st === 'play' && isTouchDevice() && !(act && act.craft) &&
      (state.mode === 'driving' || act);
    touchBtn.style.display = show ? 'block' : 'none';
    touchBtn.textContent = state.mode === 'driving' ? 'Exit' : (act && act.text) || 'Enter';
  }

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

  /* ---------- car candidates ---------- */

  function footPos() {
    return state.pos;
  }

  function dist2(ax, az, bx, bz) {
    var dx = ax - bx, dz = az - bz;
    return dx * dx + dz * dz;
  }

  /* Nearest enterable car within ENTER_RADIUS, or null. Candidates: his
   * own car when it stands as RC.car.mesh, the static cars he left
   * (props), unconsumed parked entries that have a world mesh, and
   * moving traffic. The physics body's position is deliberately NOT a
   * candidate: while he drives a taken car it sits at that car. */
  function nearestCar() {
    var p = footPos();
    if (!p) return null;
    var r2 = ENTER_RADIUS * ENTER_RADIUS;
    var best = null;
    var bestD = r2;
    function burntCar(mesh) {
      return !!(mesh && RC.car && RC.car.health &&
        typeof RC.car.health.state === 'function' &&
        RC.car.health.state(mesh) === 'burnt');
    }
    function consider(mesh, cand) {
      if (!mesh || burntCar(mesh) || cand.prop && cand.prop.away) return;
      var d = dist2(p.x, p.z, mesh.position.x, mesh.position.z);
      if (d <= bestD && d < r2) { bestD = d; best = cand; }
    }
    if (ownStanding && RC.car && RC.car.mesh) {
      consider(RC.car.mesh, { kind: 'own' });
    }
    for (var i = 0; i < props.length; i++) {
      consider(props[i].mesh, { kind: props[i].kind, prop: props[i], entry: props[i].entry });
    }
    var parked = RC.data && RC.data.parkedCars;
    if (parked && typeof parked.length === 'number') {
      /* every placed, unconsumed entry within range, nearest wins;
         unsold dealership stock and entries the world never placed (no
         mesh, e.g. inside the start clear radius) cannot be entered */
      for (var pi = 0; pi < parked.length; pi++) {
        var e = parked[pi];
        if (!e || e.forsale || typeof e.x !== 'number' || consumed[entryKey(e)]) continue;
        var dp = dist2(p.x, p.z, e.x, e.z);
        var pm = dp <= bestD && dp < r2 ? parkedMesh(e) : null;
        if (pm && !burntCar(pm)) {
          bestD = dp;
          best = { kind: 'parked', entry: e };
        }
      }
    }
    var vehicles = ((RC.traffic && RC.traffic.vehicles) || [])
      .concat((RC.police && RC.police.roadblocks) || []);
    for (var vi = 0; vi < vehicles.length; vi++) {
      var v = vehicles[vi];
      if (!v || typeof v.x !== 'number' || burntCar(v.mesh)) continue;
      /* a friend asks for one of the town's; what is asked for is spoken for */
      if (v.net && RC.lanTrafficEntry && !RC.lanPopulation.guest() &&
          RC.lanTrafficEntry.held(v)) continue;
      var dv = dist2(p.x, p.z, v.x, v.z);
      if (dv <= bestD && dv < r2) { bestD = dv; best = { kind: 'traffic', vehicle: v }; }
    }
    return best;
  }

  function entryKey(e) {
    return (e.edgeId || 'x') + '#' +
      (e.t !== undefined ? e.t : e.x + ',' + e.z);
  }

  /* The world mesh of a parked data entry: a direct child of the world
   * group sitting at the entry position. Taken cars are attached out of
   * the world group, so they never match here. */
  function parkedMesh(entry) {
    if (!scene || !entry) return null;
    var world = scene.getObjectByName('world');
    if (!world) return null;
    var kids = world.children;
    for (var i = 0; i < kids.length; i++) {
      var o = kids[i];
      if (Math.abs(o.position.x - entry.x) < 0.75 &&
          Math.abs(o.position.z - entry.z) < 0.75 && o.children.length) {
        return o;
      }
    }
    return null;
  }

  /* A crash pushes a parked car off its spot: it leaves the world group
     like a taken one and stands among the props, still nobody's theft.
     False for a car that has no entry or is for sale. */
  function loosen(mesh) {
    var e = ((RC.data && RC.data.parkedCars) || []).find(function (p) {
      return p && !p.forsale && Math.abs(p.x - mesh.position.x) < 0.75 &&
        Math.abs(p.z - mesh.position.z) < 0.75 && !consumed[entryKey(p)];
    });
    if (!e || !scene || parkedMesh(e) !== mesh) return false;
    scene.attach(mesh);
    mesh.rotation.set(0, e.rotationY || 0, 0);
    if (RC.parkedGround) RC.parkedGround.pose(mesh);
    consumed[entryKey(e)] = { mesh: mesh, entry: e };
    props.push({ mesh: mesh, kind: 'parked', entry: e, moved: true });
    return true;
  }

  /* Before driving a foreign car, keep his own car standing where he
   * left it: a standing twin from the same model factory takes its
   * place while the real mesh hides (car.js keeps syncing the hidden
   * mesh to the driving state). The twin's lights stay off — it is a
   * parked car. */
  /* The parked car of the map at ex, ez now stands at x, z, or lies there on
     its side (side not 0): a blast in a LAN host's town threw it. */
  function lay(ex, ez, x, z, h, side) {
    var prop = hostsParked(ex, ez);
    if (!prop) return;
    RC.vehicleRoll.forget(prop.mesh);
    prop.mesh.position.set(x, RC.car.groundHeight(x, z), z);
    prop.mesh.rotation.set(0, h, 0);
    if (side) RC.vehicleRoll.topple(prop.mesh, side);
    else if (RC.parkedGround) RC.parkedGround.pose(prop.mesh);
    RC.car.refreshObstacles();
  }

  /* The parked car of the map at ex, ez burnt out in a LAN host's town. */
  function burn(ex, ez) {
    var prop = hostsParked(ex, ez);
    if (prop) RC.car.health.char(prop.mesh);
  }

  /* that car, taken from the map so that it can be changed */
  function hostsParked(ex, ez) {
    function there(e) { return e && Math.abs(e.x - ex) < 0.1 && Math.abs(e.z - ez) < 0.1; }
    var prop = props.filter(function (p) { return there(p.entry); })[0];
    if (!prop) {
      var mesh = parkedMesh(((RC.data && RC.data.parkedCars) || []).filter(there)[0]);
      if (!mesh || !loosen(mesh)) return null;
      prop = props[props.length - 1];
    }
    prop.laid = true;
    return prop;
  }

  /* out of the town while a friend has it, and back again; true when done */
  function stow(ex, ez, gone) {
    var prop = gone ? hostsParked(ex, ez) :
      props.filter(function (p) {
        return p.away && p.entry && Math.abs(p.entry.x - ex) < 0.1 && Math.abs(p.entry.z - ez) < 0.1;
      })[0];
    if (!prop || !scene) return false;
    prop.away = gone;
    if (gone) scene.remove(prop.mesh);
    else scene.add(prop.mesh);
    if (RC.car && RC.car.refreshObstacles) RC.car.refreshObstacles();
    return true;
  }

  /* where the map's parked vehicle from ex, ez stands, if it has been moved */
  function parkedAt(ex, ez) {
    var prop = props.filter(function (p) {
      return p.entry && !p.away && Math.abs(p.entry.x - ex) < 0.1 && Math.abs(p.entry.z - ez) < 0.1;
    })[0];
    return prop ? { x: prop.mesh.position.x, z: prop.mesh.position.z, h: prop.mesh.rotation.y } : null;
  }

  /* What he left standing that may be cleared (vehicle-respawn.js): cars
     taken from traffic, and cars of the map moved from their spot or burnt
     out. His own and bought ones never. */
  function unattended(laid) {
    var out = [];
    function burnt(mesh) { return RC.car.health.state(mesh) === 'burnt'; }
    function ours(e) { return e && !e.owned && !e.forsale; }
    props.forEach(function (p) {
      var e = p.entry;
      if (p.kind === 'traffic') out.push({ mesh: p.mesh, prop: p, entry: null });
      else if (p.kind === 'parked' && !p.away && (laid || !p.laid) && ours(e) &&
          (burnt(p.mesh) || Math.hypot(p.mesh.position.x - e.x, p.mesh.position.z - e.z) > 3)) {
        out.push({ mesh: p.mesh, prop: p, entry: e });
      }
    });
    ((RC.data && RC.data.parkedCars) || []).forEach(function (e) {
      if (!ours(e) || consumed[entryKey(e)]) return;
      var mesh = parkedMesh(e);
      if (mesh && burnt(mesh)) out.push({ mesh: mesh, prop: null, entry: e });
    });
    return out;
  }

  function retire(v) {
    RC.vehicleRoll.forget(v.mesh);
    if (RC.car.health.state(v.mesh) !== 'ok') RC.car.health.reset(v.mesh);
    if (v.prop) {
      props.splice(props.indexOf(v.prop), 1);
      restoreTaken(v.prop.kind, v.mesh, v.entry);
    }
    RC.car.refreshObstacles();
  }

  /* those go back to their places: the host's town is new, or left. Given
     ex, ez: the host has put that one car of the map back, whoever moved it
     or burnt it out here. */
  function standBack(ex, ez) {
    var one = ex !== undefined;
    function there(e) { return e && Math.abs(e.x - ex) < 0.1 && Math.abs(e.z - ez) < 0.1; }
    if (one) {
      var standing = ((RC.data && RC.data.parkedCars) || []).filter(there)[0];
      var burnt = standing && !consumed[entryKey(standing)] && parkedMesh(standing);
      if (burnt && RC.car.health.state(burnt) !== 'ok') RC.car.health.reset(burnt);
    }
    props = props.filter(function (p) {
      if (one ? p.kind !== 'parked' || p.away || !there(p.entry) : !p.laid) return true;
      RC.vehicleRoll.forget(p.mesh);
      if (RC.car.health && RC.car.health.state(p.mesh) !== 'ok') RC.car.health.reset(p.mesh);
      restoreTaken(p.kind, p.mesh, p.entry);
      return false;
    });
    if (RC.car && RC.car.refreshObstacles) RC.car.refreshObstacles();
  }

  /* a tipped vehicle's mesh is off to the side of where it stands */
  function standsAt(mesh) {
    var b = RC.vehicleRoll.base(mesh);
    return { x: b ? b.x : mesh.position.x, y: 0, z: b ? b.z : mesh.position.z };
  }

  function preserveOwnCar() {
    if (!ownStanding || !scene || !RC.car || !RC.car.mesh) return;
    if (!RC.models || typeof RC.models.sedan !== 'function') return;
    var twin = null;
    try { twin = RC.models.sedan({}); } catch (e) { twin = null; }
    if (!twin) return;
    var parts = RC.models.sedanParts.attach(twin);
    if (RC.fittedCabin && parts.doorLeft) RC.fittedCabin.fit(parts.doorLeft.parent);
    twin.name = 'standing-car';
    if (RC.garagePaint) RC.garagePaint.keepOwn(twin);
    var stood = RC.vehicleRoll.base(RC.car.mesh);
    twin.position.copy(RC.car.mesh.position);
    twin.rotation.y = RC.car.mesh.rotation.y;
    if (stood) twin.position.set(stood.x, 0, stood.z);
    twin.traverse(function (o) {
      if (o.isLight) { o.visible = false; o.intensity = 0; }
      if (o.isMesh && o.material && o.material.emissive &&
          typeof o.material.emissiveIntensity === 'number') {
        o.material.emissiveIntensity = 0.05;
      }
    });
    scene.add(twin);
    if (RC.alignment) RC.alignment.show(twin, 'own');
    if (RC.carLod) RC.carLod.attachOwn(twin, twin);
    if (!stood && RC.parkedGround) RC.parkedGround.pose(twin);
    RC.vehicleRoll.move(RC.car.mesh, twin);      /* lying as he left it */
    props.push({ mesh: twin, kind: 'own' });
    ownStanding = false;
    RC.car.mesh.visible = false;
  }

  function removeProp(prop) {
    var i = props.indexOf(prop);
    if (i >= 0) props.splice(i, 1);
    if (prop.mesh && prop.mesh.parent) prop.mesh.parent.remove(prop.mesh);
  }

  function report(event, detail, vehicle) {
    if (RC.police && typeof RC.police.report === 'function') {
      try { RC.police.report(event, detail, vehicle); } catch (e) {}
    }
  }

  /* A theft is told once, whether it begins by pulling the driver out or by
     getting in. */
  function stolen(vehicle) {
    if (vehicle.reported) return;
    vehicle.reported = true;
    report('carJacking', { movingCar: true, x: vehicle.x, z: vehicle.z }, vehicle.mesh);
  }

  /* somebody already on his feet runs off `way`, seen for FLEE_TIME */
  function flee(figure, rig, way) {
    var blob = makeContactShadow(1.2);
    if (blob) {
      blob.position.set(figure.position.x, figure.position.y + 0.03, figure.position.z);
      scene.add(blob);
    }
    fleers.push({ mesh: figure, walk: RC.gait.make(rig, figure), blob: blob,
      dx: way.x, dz: way.z, t: FLEE_TIME });
  }

  function spawnFleer(x, z, heading) {
    if (!scene || typeof THREE === 'undefined') return;
    var g = null;
    if (RC.models && RC.models.characters &&
        typeof RC.models.characters.pedestrian === 'function') {
      g = RC.models.characters.pedestrian(Math.random() < 0.5 ? 0 : 1);
    }
    if (!g) return;
    /* Bind at the origin, before moving the driver to the car door. */
    var runner = RC.pedestrians && g.name.indexOf('pedestrian-') === 0
      ? RC.pedestrians.rigWalker(g) : null;
    g.position.set(x, 0, z);
    g.rotation.y = heading + Math.PI / 2;
    scene.add(g);
    var blob = makeContactShadow(1.2);
    if (blob) {
      blob.position.set(x, 0.03, z);
      scene.add(blob);
    }
    /* run away from the car, to its left side */
    var fx = -Math.sin(heading), fz = -Math.cos(heading);
    fleers.push({
      mesh: g,
      walk: RC.gait.make(runner, g),
      blob: blob,
      dx: fz, dz: -fx,          /* left of the car's facing */
      t: FLEE_TIME
    });
  }

  function updateFleers(dt) {
    RC.driverExtraction.update(dt);
    for (var i = fleers.length - 1; i >= 0; i--) {
      var f = fleers[i];
      f.t -= dt;
      f.mesh.position.x += f.dx * FLEE_SPEED * dt;
      f.mesh.position.z += f.dz * FLEE_SPEED * dt;
      if (f.walk) {
        f.walk.step(dt, f.mesh.position.x, f.mesh.position.y, f.mesh.position.z, f.mesh.rotation.y);
      }
      if (f.blob) {
        f.blob.position.set(f.mesh.position.x, 0.03, f.mesh.position.z);
      }
      if (f.t <= 0) {
        /* an expired fleer leaves the array here, so the round reset
           never disposes it: free what it owns now, as restoreRound does */
        if (f.mesh.parent) f.mesh.parent.remove(f.mesh);
        if (f.mesh) disposeTree(f.mesh);
        if (f.blob && f.blob.parent) f.blob.parent.remove(f.blob);
        if (f.blob) disposeTree(f.blob);
        fleers.splice(i, 1);
      }
    }
  }

  /* ---------- enter / exit ---------- */

  /* Getting back in returns to the camera mode he had before stepping
     out: exit() forces chase on foot (no cockpit there, and the car
     exterior must show), and enter() gives the mode back before the
     snap, so the view returns to what he left. */
  function restoreDriveCamera() {
    fitCabin(state.car && state.car.mesh);
    if (RC.camera && typeof RC.camera.setMode === 'function') {
      RC.camera.setMode(modeBeforeExit);
    }
  }

  function atFreeCruiser() {
    var c = state.mode === 'foot' && !fall && nearestCar();
    return !!(c && c.vehicle && RC.police && RC.police.free(c.vehicle));
  }

  /* friends know the one standby ambulance by this (lan/vehicles.js) */
  function markStandby(mesh, e) {
    if (e && e.standby) mesh.userData.net = -1;
  }

  function enter(candidate, trip) {
    ensureInit();
    if (state.mode !== 'foot') return false;
    if (fall || (RC.homes && RC.homes.active && !carIndoors()) || (RC.flight && RC.flight.active())) return false;
    var c = candidate || nearestCar();
    if (!c) return false;
    if (c.kind === 'own' && !c.prop) {
      /* his own car, standing as RC.car.mesh */
      state.mode = 'driving';
      state.car = { kind: 'own', mesh: RC.car.mesh };
      ownStanding = false;
      showFigure(false);
      restoreDriveCamera();
      if (RC.camera && typeof RC.camera.snap === 'function' && RC.car.state) {
        RC.camera.snap(RC.car.state);
      }
      syncTouchButton(true);
      return true;
    }
    if (c.kind === 'own' && c.prop) {
      /* re-entering his own car where he left it: the standing twin
         steps aside and the real mesh takes over at the same pose */
      var twin = c.prop.mesh;
      var stood = RC.vehicleRoll.base(twin);
      var tx = stood ? stood.x : twin.position.x, tz = stood ? stood.z : twin.position.z;
      var th = twin.rotation.y;
      RC.vehicleRoll.move(twin, RC.car.mesh);
      removeProp(c.prop);
      if (RC.car && typeof RC.car.reset === 'function') {
        RC.car.reset({ x: tx, y: 0, z: tz }, th);
      }
      if (RC.car && RC.car.mesh) RC.car.mesh.visible = true;
      state.mode = 'driving';
      state.car = { kind: 'own', mesh: RC.car.mesh };
      ownStanding = false;
      showFigure(false);
      restoreDriveCamera();
      if (RC.camera && typeof RC.camera.snap === 'function' && RC.car.state) {
        RC.camera.snap(RC.car.state);
      }
      syncTouchButton(true);
      return true;
    }
    if (c.kind === 'parked' && (!c.prop || c.prop.moved)) {
      /* theft: take the parked car with its own mesh and colour */
      var e = c.entry;
      var mesh = c.prop ? c.prop.mesh : parkedMesh(e);
      var at = c.prop ? { x: mesh.position.x, z: mesh.position.z, h: mesh.rotation.y } :
        { x: e.x, z: e.z, h: e.rotationY || 0 };
      if (c.prop) removeProp(c.prop);
      preserveOwnCar();
      if (mesh && scene && typeof scene.attach === 'function') {
        scene.attach(mesh);   /* out of the world group, world pose kept */
        mesh.rotation.set(0, at.h, 0);  /* pure yaw before the wheel model copies it */
      }
      consumed[entryKey(e)] = { mesh: mesh, entry: e };
      // Restore the original moving meshes, including any punctured
      // tyres, torn panels and damaged paint. Health is keyed by mesh.
      if (mesh.userData.unmerge) mesh.userData.unmerge();
      (mesh.userData.wheels || []).forEach(function (wheel) {
        if (!wheel.userData.radius) {
          var box = new THREE.Box3().setFromObject(wheel);
          wheel.userData.radius = Math.max(0.05, (box.max.y - box.min.y) / 2);
        }
      });
      if (RC.car && typeof RC.car.reset === 'function') {
        RC.car.reset({ x: at.x, y: 0, z: at.z }, at.h);
      }
      /* a bought car is legal property — only a stolen parked car
         reports the theft (dealership.js flags its entries owned; the
         hospital's standby ambulance is there to be taken) */
      if (!e.owned && !e.standby) report('carTheft', { parkedCar: true, x: at.x, z: at.z }, mesh);
      state.mode = 'driving';
      state.car = { kind: 'parked', mesh: mesh, entry: e };
      markStandby(mesh, e);
      showFigure(false);
      restoreDriveCamera();
      if (RC.camera && typeof RC.camera.snap === 'function' && RC.car.state) {
        RC.camera.snap(RC.car.state);
      }
      syncTouchButton(true);
      return true;
    }
    if (c.kind === 'parked' && c.prop) {
      /* re-entering a taken car he left standing — no new crime */
      var pmesh = c.prop.mesh;
      var pentry = c.prop.entry;
      removeProp(c.prop);
      if (scene) scene.add(pmesh);   /* removeProp took it out of the scene */
      preserveOwnCar();
      if (RC.car && typeof RC.car.reset === 'function') {
        RC.car.reset(standsAt(pmesh), pmesh.rotation.y);
      }
      state.mode = 'driving';
      state.car = { kind: 'parked', mesh: pmesh, entry: pentry };
      markStandby(pmesh, pentry);
      showFigure(false);
      restoreDriveCamera();
      if (RC.camera && typeof RC.camera.snap === 'function' && RC.car.state) {
        RC.camera.snap(RC.car.state);
      }
      syncTouchButton(true);
      return true;
    }
    if (c.kind === 'traffic' && c.prop) {
      /* re-entering a jacked car he left standing — no new crime */
      var tmesh = c.prop.mesh;
      removeProp(c.prop);
      if (scene) scene.add(tmesh);   /* removeProp took it out of the scene */
      preserveOwnCar();
      if (RC.car && typeof RC.car.reset === 'function') {
        RC.car.reset(standsAt(tmesh), tmesh.rotation.y);
      }
      state.mode = 'driving';
      state.car = { kind: 'traffic', mesh: tmesh };
      showFigure(false);
      restoreDriveCamera();
      if (RC.camera && typeof RC.camera.snap === 'function' && RC.car.state) {
        RC.camera.snap(RC.car.state);
      }
      syncTouchButton(true);
      return true;
    }
    /* traffic: carjack — the driver flees on foot, the theft is reported,
       and the taken car keeps its own mesh and colour */
    var v = c.vehicle;
    /* The LAN row reads the mesh, so a former traffic car keeps its net ID. */
    if (v.mesh && v.net) v.mesh.userData.net = v.net;
    var fx = v.fx || 0, fz = v.fz || 0;
    var vh = (fx || fz) ? Math.atan2(-fx, -fz) : 0;
    /* a block car stands across the road */
    if (v.mesh && v.mesh.userData.roadblock) vh = v.mesh.rotation.y;
    /* a police car is not his while its officer can stop him */
    if (RC.police && RC.police.contest(v)) { tell(RC.police.refusal(v)); return false; }
    preserveOwnCar();
    /* a police car: its officer does not flee, he comes after the player */
    var police = RC.police && RC.police.takeCruiser(v);
    stolen(v);
    /* a vehicle with seats had its people pulled out, or nobody in it */
    if (!police && !v.driverOut && !(v.mesh && v.mesh.crew)) {
      var atDoor = trip && trip.stand;
      spawnFleer(atDoor ? atDoor.x : v.x - Math.cos(vh) * EXIT_SIDE,
        atDoor ? atDoor.z : v.z + Math.sin(vh) * EXIT_SIDE, vh);
    }
    if (v.mesh && scene && typeof scene.attach === 'function') {
      scene.attach(v.mesh);
      /* attach can express southward yaw with half-turns on X and Z.
         Restore pure yaw before the driving loop updates Y alone. */
      v.mesh.rotation.set(0, vh, 0);
    }
    var vehicles = (RC.traffic && RC.traffic.vehicles) || [];
    var idx = vehicles.indexOf(v);
    if (idx >= 0) vehicles.splice(idx, 1);
    if (RC.car && typeof RC.car.reset === 'function') {
      RC.car.reset({ x: v.x, y: 0, z: v.z }, vh);
      if (RC.car.state && typeof v.speed === 'number') {
        RC.car.state.speed = v.speed;
      }
    }
    state.mode = 'driving';
    state.car = { kind: 'traffic', mesh: v.mesh || null };
    showFigure(false);
    restoreDriveCamera();
    if (RC.camera && typeof RC.camera.snap === 'function' && RC.car.state) {
      RC.camera.snap(RC.car.state);
    }
    syncTouchButton(true);
    return true;
  }

  /* side: -1 out on the driver's side, 1 on the other; left out, the
     driver's side. A wall there still sends him to the other one. */
  function exit(side, trip, escape) {
    ensureInit();
    if (state.mode !== 'driving' && !(escape && state.mode === 'passenger')) return false;
    var car = RC.car && RC.car.state, leaving = state.car && state.car.mesh;
    /* step out only when the car is nearly still — no jumping out at
       speed; the car keeps driving until it slows */
    if (car && typeof car.speed === 'number' &&
        Math.abs(car.speed) > EXIT_MAX_SPEED) {
      return false;
    }
    var cx = car && car.pos ? car.pos.x : state.pos.x;
    var cz = car && car.pos ? car.pos.z : state.pos.z;
    var h = car ? car.heading : state.heading;
    /* out of a car that lies over: beside the body, not inside it */
    var lie = RC.vehicleRoll.lie((state.car && state.car.mesh) || RC.car.mesh);
    if (RC.vehicleEntry.active) RC.vehicleEntry.cancel();
    if (lie && !trip && !escape) {
      trip = RC.vehicleEntry.opening(state.car.mesh, side || -1);
      if (trip === false) return false;
    }
    var out = lie ? lie.half + 0.6 : EXIT_SIDE;
    var mid = lie ? lie.off : 0;
    if (car && car.pos && RC.car && typeof RC.car.reset === 'function') {
      /* leave the car parked cleanly where it stands: stopped, at
         idle, wheels straight, so the HUD reads zero beside it */
      if (!lie) RC.car.reset({ x: cx, y: car.pos.y || 0, z: cz }, h);
      else car.speed = 0;  // reset would briefly put the wreck back on its tyres
    }
    if (state.car && state.car.kind !== 'own' && state.car.mesh) {
      /* the taken car stays standing where he left it, enterable again */
      props.push({
        mesh: state.car.mesh,
        kind: state.car.kind,
        entry: state.car.entry
      });
      /* exit shows the stolen car — and not the own mesh that cockpit
         view may have swapped in while driving it */
      state.car.mesh.visible = true;
      if (RC.car && RC.car.mesh) RC.car.mesh.visible = false;
    } else {
      ownStanding = true;
    }
    state.mode = 'foot';
    /* stepping out of a cockpit view would leave the car exterior
       hidden — back to the chase camera on foot. The mode he had is
       kept in modeBeforeExit and restored by the next enter(). */
    if (RC.camera && typeof RC.camera.setMode === 'function') {
      if (typeof RC.camera.getMode === 'function') {
        modeBeforeExit = RC.camera.getMode();
      }
      RC.camera.setMode('chase');
    }
    state.car = null;
    state.speed = 0;
    state.heading = h;
    if (!state.pos) state.pos = new THREE.Vector3();
    /* out on the driver's side, or on the other when a wall is there */
    var door = (side === 1 ? [1, -1] : [-1, 1]).map(function (s) {
      var x = mid + s * out;
      var spot = { x: cx + Math.cos(h) * x, z: cz - Math.sin(h) * x };
      var free = { x: spot.x, z: spot.z };
      stopAtWalls({ x: cx, z: cz }, free);
      free.off = Math.hypot(free.x - spot.x, free.z - spot.z);
      return free;
    });
    door = door[0].off > 0.3 && door[1].off < door[0].off ? door[1] : door[0];
    if (trip) {
      door = trip.stand;
      state.heading = h + trip.out * 1.05;
    }
    state.pos.set(escape ? escape.x : door.x, 0, escape ? escape.z : door.z);
    faceYaw = null;
    /* stand on the ground where he steps out, no ease-in pop */
    footY = groundAt(state.pos.x, state.pos.z);
    showFigure(true);
    if (figure) {
      figure.position.copy(state.pos);
      figure.position.y = footY;
      figure.rotation.set(0, state.heading, 0);
      poseLimbs(0, 0, 0, 0, 0);
      if (rig) poseGrip(0);
    }
    if (contactShadow) {
      contactShadow.position.set(state.pos.x, footY + 0.015, state.pos.z);
    }
    if (RC.camera && typeof RC.camera.snap === 'function') {
      RC.camera.snap({ pos: state.pos, heading: state.heading, speed: 0 });
    }
    syncTouchButton(false);
    if (leaving && RC.models && RC.models.fleetCabins) RC.models.fleetCabins.dispose(leaving);
    return true;
  }

  /* Put the player, the mode, taken cars and fleeing drivers back.
   * The shell calls this on a new game, after it resets RC.car. */
  /* Put taken cars, standing props and fleeing drivers back (round
     reset). Shared by reset() and init(). */
  /* Dispose what a removed object owns. The model factories build
     geometries and materials per call, so those go with the object;
     packed-model textures are cached in the asset cache and shared
     between cars, so maps stay - except the per-instance canvas
     textures (contact shadow, license plate) when the caller passes
     perInstanceMaps for an object that owns them (the standing copy
     of the own car). Mirrors traffic.js removeVehicle. */
  function disposeTree(root, perInstanceMaps) {
    if (!root) return;
    if (RC.models && RC.models.fleetCabins && typeof RC.models.fleetCabins.dispose === 'function') {
      RC.models.fleetCabins.dispose(root);
    }
    if (RC.models && RC.models.firetruckCabin && typeof RC.models.firetruckCabin.dispose === 'function') {
      RC.models.firetruckCabin.dispose(root);
    }
    root.traverse(function (o) {
      if (o.geometry && o.geometry.dispose) o.geometry.dispose();
      if (o.isSkinnedMesh && o.skeleton) o.skeleton.dispose();
      var ms = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      var nm = o.name || '';
      for (var i = 0; i < ms.length; i++) {
        var m = ms[i];
        if (!m) continue;
        if (perInstanceMaps && m.map && m.map.dispose &&
            (nm === 'contact-shadow' || nm.indexOf('license_plate') === 0)) {
          m.map.dispose();
        }
        if (m.dispose) m.dispose();
      }
    });
  }

  function restoreRound() {
    RC.vehicleEntry.cancel();
    if (bail) { bail.run.stop(); bail = null; }
    pressed = 0;
    stopping = false;
    endFall();
    if (RC.homes) RC.homes.clear();
    if (RC.farm) RC.farm.reset();
    if (RC.burglary) RC.burglary.clear();
    if (roomLight.value) roomLight.value.w = 0;
    /* taken cars go back: parked meshes return to the world group,
       jacked traffic meshes leave (the fleet respawns with the round) */
    if (state.car && state.car.kind !== 'own' && state.car.kind !== 'tank' && state.car.mesh) {
      restoreTaken(state.car.kind, state.car.mesh, state.car.entry);
    }
    for (var i = 0; i < props.length; i++) {
      var p = props[i];
      if (p.kind === 'own') {
        if (p.mesh.parent) p.mesh.parent.remove(p.mesh);
        /* the standing copy owns its build: free it, including its own
           contact-shadow and plate canvas textures */
        disposeTree(p.mesh, true);
      } else {
        restoreTaken(p.kind, p.mesh, p.entry);
      }
    }
    props = [];
    consumed = {};
    for (var f = 0; f < fleers.length; f++) {
      if (fleers[f].mesh && fleers[f].mesh.parent) {
        fleers[f].mesh.parent.remove(fleers[f].mesh);
      }
      if (fleers[f].mesh) disposeTree(fleers[f].mesh);
      if (fleers[f].blob && fleers[f].blob.parent) {
        fleers[f].blob.parent.remove(fleers[f].blob);
      }
      if (fleers[f].blob) disposeTree(fleers[f].blob);
    }
    fleers = [];
    RC.driverExtraction.clear();
    if (RC.car && RC.car.mesh) RC.car.mesh.visible = true;
    /* parked meshes just moved back to their entries: the driving
       obstacle cache must be collected again on the next update */
    if (RC.car && RC.car.refreshObstacles) RC.car.refreshObstacles();
  }

  /* Shell seam: call at startup and at every round start (app.js).
     Registers the enter/exit listener through ensureInit and puts the
     player in the driving seat of his own car — rounds start in the
     car — so the mode, the engine audio fade (audio.js engineFade) and
     the shell's car-update gate read the right state from frame one. */
  function init() {
    ensureInit();
    RC.models.playerInjury.reset();
    state.wounds = null;
    restoreRound();
    ownStanding = false;
    state.mode = 'driving';
    state.car = (RC.car && RC.car.mesh) ? { kind: 'own', mesh: RC.car.mesh } : null;
    state.speed = 0;
    state.running = false;
    var car = RC.car && RC.car.state;
    if (car && car.pos) {
      if (!state.pos) state.pos = new THREE.Vector3();
      state.pos.copy(car.pos);
      state.heading = car.heading || 0;
    }
    showFigure(false);
    releaseGrip();
    if (walk) walk.rest();
    if (climb) climb.reset();
    if (rig) rig.armR.parent.rotation.x = 0;
    if (contactShadow) contactShadow.visible = false;
    syncTouchButton(true);
  }

  /* During custody the arrest scene moves the same skinned player,
     without advancing walking input or taking over its camera. */
  function poseArrest(pos, heading, crouch, reach, seated) {
    endFall();
    releaseGrip();
    if (walk) walk.rest();
    if (climb) climb.reset();
    showFigure(true);
    state.pos.copy(pos);
    state.heading = heading;
    state.speed = 0;
    figure.position.copy(pos);
    var ground = groundAt(pos.x, pos.z), angle = crouch * 0.9;
    /* Opposite hip and knee angles keep the soles level. The root terms
       are the measured thigh shortening and hinge-offset lift at this scale. */
    figure.position.y = ground - 0.27 * seated - 0.37 * (1 - Math.cos(angle)) +
      0.0466 * Math.sin(angle);
    figure.rotation.set(0, heading, 0);
    poseLimbs(angle + seated * 1.18, -angle, reach + (1.28 - reach) * seated,
      Math.abs(reach) * 0.4, -crouch * 0.44);
    if (contactShadow) {
      contactShadow.visible = seated < 0.4;
      contactShadow.position.set(pos.x, ground + 0.03, pos.z);
    }
  }

  function otherPose() {
    return RC.tankEntry && RC.tankEntry.active || RC.arrest.active || RC.combatInput.unarmed && RC.combatInput.guarding ||
      climb && climb.active || RC.homes && RC.homes.stairAt(state.pos.x, state.pos.z);
  }

  var DOWN_FOR = 8;         /* s on the ground before he can pull himself up */
  var LIES = 1.4;           /* s into a fall, when he is flat (FALL_BACK) */
  var BLOOD = 40;           /* health points all of it is */
  var struckFrom = { x: 0, z: 1 };

  /* His wounds (state.wounds, js/wounds.js), each frame of play, on foot or
     not: they bleed health away, a bad one puts him on the ground, and full
     health is the end of them. */
  function bleed(dt) {
    var w = state.wounds;
    if (!w) return;
    if (RC.satnavHealth.value >= 100 || RC.cheats && RC.cheats.invincible) {
      state.wounds = null;
      RC.models.playerInjury.lasting(null);
      return;
    }
    var before = w.bleed;
    RC.wounds.advance(w, dt);
    RC.satnavHealth.hurt(w.bleed >= 1 ? 100 : (w.bleed - before) * BLOOD);
    if (!state.wounds) return;                 /* that was the end of him */
    RC.models.playerInjury.lasting(w, RC.satnavHealth.value);
    if (w.outcome === 'down' && state.mode === 'foot' && !RC.arrest.active) {
      if (!fall) knockDown(struckFrom.x, struckFrom.z, 0.1);
      if (fall && !fall.held) fall.held = { t: 0 };
    }
  }

  /* Held down by a wound: false once he may go on getting up. With more
     still to bleed than he has he stays, and dies of it. */
  function stillDown(dt) {
    var w = state.wounds;
    if (!w || w.outcome !== 'down') return false;
    fall.held.t += dt;
    var toCome = w.wounds.reduce(function (sum, one) { return sum + one.blood; }, w.bleed);
    if (fall.held.t < DOWN_FOR || toCome >= 1) {
      /* or he takes it for a stuck game */
      if (RC.hud && RC.hud.flash) {
        RC.hud.flash(toCome >= 1 ? 'You are bleeding out' : 'You are down. Hold on…');
      }
      return true;
    }
    RC.wounds.stop(w);                         /* he has bound it up */
    w.outcome = 'wounded';
    return false;
  }

  function injure(part, dx, dz, severity) {
    if (RC.cheats && RC.cheats.invincible) return false;
    if (state.mode !== 'foot' || fall) return null;
    struckFrom = { x: dx, z: dz };
    var unstable = RC.models.playerInjury.hit(part, dx, dz, severity);
    return unstable && !otherPose() ? knockDown(dx, dz, 0.1) : null;
  }

  /* Astride a motorbike: the same figure that walks, hands on the grips and
     feet on the rests. z is how far back on the seat; splay and arms open
     the legs round the tank and close the hands to the bars. */
  var RIDE = { hip: 1.27, knee: -1.07, shoulder: 0.385, elbow: 0.57, lean: -0.25,
    splay: 0.34, arms: 0.085, z: 0.19 };

  /* share 1 is the riding pose; less of it as he comes off the bike */
  function poseAstride(share, knee, shoulder, lean) {
    poseLimbs(RIDE.hip * share, RIDE.knee * share + knee,
      RIDE.shoulder * share + shoulder, RIDE.elbow * share, RIDE.lean * share + lean, true);
    if (!rig) return;
    /* fingers round the bars until he is pulled off them */
    if (rig.grip) rig.grip(share > 0.9 ? 1 : 0, share > 0.9 ? 1 : 0);
    rig.legR.rotation.z = RIDE.splay * share;
    rig.legL.rotation.z = -RIDE.splay * share;
    rig.armR.rotation.z = -RIDE.arms * share;
    rig.armL.rotation.z = RIDE.arms * share;
  }

  /* carried by the bike's leaning part; posePulled starts from this very pose */
  function poseRide(bike) {
    if (state.mode !== 'driving' || !figure) return;
    showFigure(true);
    bike.updateWorldMatrix(true, false);
    figure.position.set(0, 0, RIDE.z);
    bike.localToWorld(figure.position);
    bike.getWorldQuaternion(figure.quaternion);
    poseAstride(1, 0, 0, 0);
    if (contactShadow) contactShadow.visible = false;
  }

  /* the same seat for a friend's figure on their bike (lan/bikes.js) */
  function seatRider(root, r, bike) {
    bike.updateWorldMatrix(true, false);
    root.position.set(0, 0, RIDE.z);
    bike.localToWorld(root.position);
    bike.getWorldQuaternion(root.quaternion);
    r.armR.parent.rotation.x = RIDE.lean;
    r.legL.rotation.x = r.legR.rotation.x = RIDE.hip;
    r.kneeL.rotation.x = r.kneeR.rotation.x = RIDE.knee;
    r.armL.rotation.x = r.armR.rotation.x = RIDE.shoulder;
    r.elbowL.rotation.x = r.elbowR.rotation.x = RIDE.elbow;
    r.legR.rotation.z = RIDE.splay;
    r.legL.rotation.z = -RIDE.splay;
    r.armR.rotation.z = -RIDE.arms;
    r.armL.rotation.z = RIDE.arms;
    if (r.grip) r.grip(1, 1);
  }

  function unseatRider(root, r) {
    root.rotation.set(0, 0, 0);
    r.armR.parent.rotation.x = 0;
    ['legL', 'legR', 'kneeL', 'kneeR', 'armL', 'armR', 'elbowL', 'elbowR'].forEach(function (name) {
      r[name].rotation.set(0, 0, 0);
    });
    if (r.grip) r.grip(0, 0);
    if (r.gait) r.gait.rest();
  }

  /* The driver on his way out of the seat, pulled by somebody at the door:
     k 0 seated to 1 standing where exit(side) puts him; tug 0..1 is how
     hard he holds himself back. The body stays with the moving car. */
  function posePulled(k, side, tug, bike) {
    var inside = RC.camera && RC.camera.getMode && RC.camera.getMode() === 'cockpit' &&
      !realCabin(carMesh());
    if (state.mode !== 'driving' || !figure || inside) return showFigure(false);
    showFigure(true);
    var car = RC.car.state;
    function part(a, b) {
      var t = clamp((k - a) / (b - a), 0, 1);
      return t * t * (3 - 2 * t);
    }
    var out = part(0, 0.85), seat = 1 - part(0.45, 1), turn = Math.sin(Math.PI * part(0, 1));
    var from = bike ? 0 : -0.4, back = bike ? -RIDE.z : 0.09;
    var x = from + (side * EXIT_SIDE - from) * out - side * 0.09 * tug;
    var z = -back * (1 - out);
    var c = Math.cos(car.heading), s = Math.sin(car.heading);
    figure.position.set(car.pos.x + x * c + z * s, 0, car.pos.z - x * s + z * c);
    figure.position.y = car.pos.y * seat + groundAt(figure.position.x, figure.position.z) * (1 - seat) -
      (bike ? 0 : 0.34) * seat;
    figure.rotation.set(0, car.heading - side * 1.2 * turn, 0);
    if (bike) poseAstride(seat, -0.7 * turn * seat, 0.35 * turn, -0.3 * turn);
    else {
      poseLimbs(1.88 * seat, -0.8 * seat - 0.7 * turn * seat, 0.85 * seat + 0.35 * turn,
        1.05 * seat, -0.3 * turn);
    }
    if (contactShadow) contactShadow.visible = false;
  }

  /* ---------- thrown down by an explosion ---------- */

  /* Seconds from the blast and the pose reached then. tilt is the whole
     body, plus is onto the back; plus swings a leg or an arm forward, a
     knee bends with minus. spread lifts the arms off the sides. */
  var KNEEL = { at: 2.6, tilt: 0, spine: -0.45, legL: 0, kneeL: -1.5, legR: 1.5, kneeR: -1.5,
    armL: 0.4, armR: 0.9, elbowL: 0.3, elbowR: 0.5, spread: 0.1 };
  var UP = { at: 3.3, tilt: 0, spine: 0, legL: 0, kneeL: 0, legR: 0, kneeR: 0,
    armL: 0, armR: 0, elbowL: 0, elbowR: 0, spread: 0 };
  var FALL_BACK = [
    { at: 0.22, tilt: 0.6, spine: -0.35, legL: 0.7, kneeL: -0.5, legR: 0.4, kneeR: -0.3,
      armL: 1.2, armR: 1.0, elbowL: 0.4, elbowR: 0.4, spread: 0.6 },
    { at: 0.55, tilt: 1.57, spine: 0, legL: 0.35, kneeL: -0.7, legR: 0.05, kneeR: -0.1,
      armL: 0, armR: 0, elbowL: 0.25, elbowR: 0.1, spread: 0.7 },
    { at: 1.5 },
    { at: 2.05, tilt: 0.35, spine: -0.4, legL: 1.5, kneeL: -1.1, legR: 1.4, kneeR: -0.8,
      armL: -0.6, armR: -0.6, elbowL: 0, elbowR: 0, spread: 0.25 },
    { at: 2.32, tilt: 0.05, spine: -0.75, legL: 1.95, kneeL: -2.1, legR: 2, kneeR: -2,
      armL: 0.7, armR: 0.8, elbowL: 0.3, elbowR: 0.4, spread: 0.15 },
    KNEEL, UP
  ];
  var FALL_FRONT = [
    { at: 0.22, tilt: -0.6, spine: 0.15, legL: -0.4, kneeL: -0.6, legR: 0, kneeR: -0.4,
      armL: 1.5, armR: 1.3, elbowL: 0.3, elbowR: 0.3, spread: 0.3 },
    { at: 0.55, tilt: -1.57, spine: 0, legL: 0, kneeL: -0.1, legR: 0.1, kneeR: -0.35,
      armL: 2.7, armR: 2.5, elbowL: 0.3, elbowR: 0.5, spread: 0.35 },
    { at: 1.5 },
    { at: 2.05, tilt: -1.2, spine: 0, legL: 1.2, kneeL: -1.57, legR: 1.2, kneeR: -1.57,
      armL: 1.3, armR: 1.3, elbowL: 0, elbowR: 0, spread: 0.1 },
    KNEEL, UP
  ];
  var BONES = ['legL', 'kneeL', 'legR', 'kneeR', 'armL', 'armR', 'elbowL', 'elbowR'];
  var THROW_TIME = 0.75;        /* s until he has slid to a stop */
  var BODY_HALF = 1;            /* m, half his length lying down, with room */

  function turnTo(from, to) {
    return Math.atan2(Math.sin(to - from), Math.cos(to - from));
  }

  /* Metres free on his way, less half his length: below zero there is a
     wall or a car so near that he drops back from it. */
  function throwRoom(dx, dz) {
    var solid = props.map(function (p) { return p.mesh; });
    var world = scene.getObjectByName('world');
    if (world) solid.push(world);
    if (RC.car && RC.car.mesh) solid.push(RC.car.mesh);
    ((RC.traffic && RC.traffic.vehicles) || []).forEach(function (v) {
      if (v && v.mesh) solid.push(v.mesh);
    });
    var ray = new THREE.Raycaster(new THREE.Vector3(state.pos.x,
      groundAt(state.pos.x, state.pos.z) + 0.6, state.pos.z),
      new THREE.Vector3(dx, 0, dz), 0, 6);
    var hit = ray.intersectObjects(solid, true)[0];
    return hit ? hit.distance - BODY_HALF : 6;
  }

  /* Throw him off his feet along (dx, dz); force is 0 to 1. He lands on
     his back or his face, whichever the blast makes of it, lies a moment
     and gets up. Returns where he comes to rest and his figure. */
  function knockDown(dx, dz, force) {
    if (RC.cheats && RC.cheats.invincible) return null;
    releaseGrip();
    if (state.mode !== 'foot' || !figure || !state.pos) return null;
    if (RC.vehicleEntry.active) RC.vehicleEntry.cancel();   /* he falls from upright */
    var len = Math.sqrt(dx * dx + dz * dz);
    if (len > 0.01) { dx /= len; dz /= len; }
    else { dx = Math.sin(state.heading); dz = Math.cos(state.heading); }
    var from = { at: 0, tilt: fall ? fall.pose.tilt : 0, spine: 0, spread: 0 };
    if (rig) {
      from.spine = rig.armR.parent.rotation.x;
      from.spread = rig.armR.rotation.z;
      BONES.forEach(function (b) { from[b] = rig[b].rotation.x; });
    }
    var go = Math.max(0, Math.min(0.7 + 2.3 * force, throwRoom(dx, dz)));
    clearCrouch();
    fall = fallFrom(dx, dz, figure.rotation.y, state.heading, from);
    fall.x = state.pos.x;
    fall.z = state.pos.z;
    fall.dx = dx * go;
    fall.dz = dz * go;
    fall.hop = from.tilt ? 0 : 0.15 + 0.3 * force;
    state.speed = 0;
    state.running = false;
    return { x: fall.x + fall.dx, z: fall.z + fall.dz, figure: figure };
  }

  /* The fall of anybody with this rig, pushed along the unit (dx, dz) while
     facing yaw: he lands on his back or face and gets up facing `heading`. */
  function fallFrom(dx, dz, yaw, heading, from) {
    var front = dx * -Math.sin(yaw) + dz * -Math.cos(yaw) >= 0;
    var along = Math.atan2(front ? -dx : dx, front ? -dz : dz);
    from = from || { at: 0, tilt: 0, spine: 0, spread: 0 };
    return {
      t: 0, keys: [from].concat(front ? FALL_FRONT : FALL_BACK), pose: from, hop: 0.24,
      front: front,
      yaw: yaw, turn: turnTo(yaw, along), back: turnTo(along, heading === undefined ? yaw : heading)
    };
  }

  /* Upright again at once: a new round, an arrest, or he has got up. */
  function endFall() {
    if (!fall) return;
    fall = null;
    figure.rotation.set(0, state.heading, 0, 'XYZ');
    if (rig) {
      rig.armR.parent.rotation.x = 0;
      rig.armL.rotation.z = rig.armR.rotation.z = 0;
    }
    if (contactShadow) {
      contactShadow.rotation.y = 0;
      contactShadow.scale.set(1, 1, 1);
    }
  }

  /* Moves a fall on by dt; false once he is up again. */
  function fallOn(f, dt) {
    f.t += dt;
    var keys = f.keys, i = 1;
    while (i < keys.length && keys[i].at <= f.t) i++;
    if (i === keys.length) return false;
    /* a key without a pose holds the one before it */
    var a = keys[i - 1], b = keys[i];
    var k = (f.t - a.at) / (b.at - a.at);
    if (i > 2) k = smoothstep(0, 1, k);
    if (a.tilt === undefined) a = keys[i - 2];
    if (b.tilt === undefined) b = a;
    var pose = f.pose = {};
    ['tilt', 'spine', 'spread'].concat(BONES).forEach(function (n) {
      pose[n] = (a[n] || 0) + ((b[n] || 0) - (a[n] || 0)) * k;
    });
    return true;
  }

  /* Lays the figure as the fall has it, its hips over (x, z) and its lowest
     point on ground y, whatever the limbs do. */
  function layFall(f, figure, rig, x, y, z) {
    var pose = f.pose;
    /* in the air he turns in line with the throw, getting up he turns back */
    var yaw = f.yaw + f.turn * smoothstep(0, 0.45, f.t) +
      f.back * smoothstep(2.05, 3.2, f.t);
    figure.rotation.set(pose.tilt, yaw, 0, 'YXZ');
    if (rig) {
      BONES.forEach(function (n) { rig[n].rotation.x = pose[n]; });
      rig.armR.parent.rotation.x = pose.spine;
      rig.armL.rotation.z = -pose.spread;
      rig.armR.rotation.z = pose.spread;
    }
    figure.position.set(0, 0, 0);
    figure.updateMatrixWorld(true);
    var hips = new THREE.Vector3(0, 0.85, 0), low = -0.12 * Math.abs(Math.sin(pose.tilt));
    if (rig) {
      hips.setFromMatrixPosition(rig.legL.matrixWorld)
        .add(new THREE.Vector3().setFromMatrixPosition(rig.legR.matrixWorld)).multiplyScalar(0.5);
      var count = rig.body.geometry.attributes.position.count, p = new THREE.Vector3();
      low = Infinity;
      for (var v = 0; v < count; v += Math.max(1, Math.floor(count / 400))) {
        rig.body.getVertexPosition(v, p).applyMatrix4(rig.body.matrixWorld);
        low = Math.min(low, p.y);
      }
    } else {
      hips.applyQuaternion(figure.quaternion);
    }
    var air = Math.min(1, f.t / 0.55);
    figure.position.set(x - hips.x, y - low + f.hop * 4 * air * (1 - air), z - hips.z);
  }

  function updateFall(dt) {
    var step = dt;
    if (fall.held) {
      step = Math.max(0, Math.min(dt, LIES - fall.t));
      if (!step && !stillDown(dt)) {
        fall.held = null;
        step = dt;
      }
    }
    if (!fallOn(fall, step)) {
      footY = groundAt(state.pos.x, state.pos.z);
      RC.models.playerInjury.reset();
      endFall();
      return;
    }
    var slid = 1 - Math.min(1, fall.t / THROW_TIME);
    slid = 1 - slid * slid;
    state.pos.x = clamp(fall.x + fall.dx * slid, -BOUNDS, BOUNDS);
    state.pos.z = clamp(fall.z + fall.dz * slid, -BOUNDS, BOUNDS);
    if (rig) {
      if (walk) walk.fade(Math.exp(-9 * dt));
      if (climb) climb.reset();
    }
    footY = groundAt(state.pos.x, state.pos.z);
    layFall(fall, figure, rig, state.pos.x, footY, state.pos.z);

    if (contactShadow) {
      contactShadow.visible = true;
      contactShadow.position.set(state.pos.x, footY + 0.015, state.pos.z);
      contactShadow.rotation.y = figure.rotation.y;
      contactShadow.scale.set(1, 1, 1 + Math.abs(Math.sin(fall.pose.tilt)));
    }
  }

  function poseLimbs(hip, knee, shoulder, elbow, lean, keepHands) {
    releaseGrip(keepHands);
    clearCrouch();
    if (!rig) return;
    if (rig.seated) RC.models.driveByArm.rest(rig);
    if (rig.pistol) rig.pistol.visible = false;
    rig.armR.parent.rotation.x = lean;
    rig.legL.rotation.z = rig.legR.rotation.z = 0;
    rig.armL.rotation.z = rig.armR.rotation.z = 0;
    rig.legL.rotation.x = rig.legR.rotation.x = hip;
    rig.kneeL.rotation.x = rig.kneeR.rotation.x = knee;
    rig.armL.rotation.x = rig.armR.rotation.x = shoulder;
    rig.elbowL.rotation.x = rig.elbowR.rotation.x = elbow;
  }

  /* at the wheel of a car, seen from outside (models/drive-by-arm.js) */
  function showDriver() {
    var own = state.car && state.car.kind === 'own';
    var mesh = state.car && (own ? RC.car.exposedCabin() : state.car.kind !== 'motorbike' && state.car.mesh);
    var inside = RC.camera && RC.camera.getMode && RC.camera.getMode() === 'cockpit' &&
      !(RC.workshopCamera && RC.workshopCamera.outside()) &&   /* the workshop looks in */
      !(RC.driveBy && RC.driveBy.blend);                       /* so does an aim */
    var realInside = !!(inside && realCabin(mesh));
    /* an internal workshop cutaway needs the seat and footwell clear */
    var cutaway = !!(RC.workshopCamera && typeof RC.workshopCamera.cutaway === 'function' &&
      RC.workshopCamera.cutaway());
    var arm = RC.models.driveByArm;
    var shown = !!(mesh && !cutaway && (!inside || realInside) && arm && rig);
    if (shown && !rig.seated) { releaseGrip(); clearCrouch(); }
    showFigure(shown);
    showHead(!!(shown && realInside));
    if (!shown) return;
    if (rig.pistol) rig.pistol.visible = false;
    var db = RC.driveBy;
    if (!arm.seat(figure, rig, mesh, RC.car.state.steer, db && db.hand(),
      db && db.pose ? db.pose() : null)) showFigure(false);
    if (contactShadow) contactShadow.visible = false;
  }

  function reset() {
    if (RC.hospitalFloors) RC.hospitalFloors.reset();
    clearCrouch();
    surrender = null;
    releaseGrip();
    raise = 0;
    hipShot = false;
    ensureInit();
    RC.models.playerInjury.reset();
    state.wounds = null;
    restoreRound();
    ownStanding = true;
    state.mode = 'foot';
    state.car = null;
    state.speed = 0;
    state.running = false;
    var car = RC.car && RC.car.state;
    var cx = car && car.pos ? car.pos.x : 0;
    var cz = car && car.pos ? car.pos.z : 0;
    var h = car ? car.heading : 0;
    state.heading = h;
    if (!state.pos) state.pos = new THREE.Vector3();
    state.pos.set(cx - Math.cos(h) * EXIT_SIDE, 0, cz + Math.sin(h) * EXIT_SIDE);
    footY = groundAt(state.pos.x, state.pos.z);
    showFigure(true);
    if (figure) {
      figure.position.copy(state.pos);
      figure.position.y = footY;
      figure.rotation.set(0, h, 0);
    }
    if (contactShadow) {
      contactShadow.visible = true;
      contactShadow.position.set(state.pos.x, footY + 0.015, state.pos.z);
    }
    syncTouchButton(false);
  }

  function restoreTaken(kind, mesh, entry) {
    if (!mesh) return;
    if (RC.models && RC.models.fleetCabins) RC.models.fleetCabins.dispose(mesh);
    if (kind === 'parked' && entry) {
      var world = scene && scene.getObjectByName('world');
      if (world && typeof world.attach === 'function') {
        world.attach(mesh);
      }
      /* back to its own parking spot, not where it was last left.
         attach can express a southward yaw as half-turns on X and Z
         (enter() clears the same scramble at theft), so reset the
         whole euler to pure yaw, not just Y */
      mesh.position.set(entry.x, 0, entry.z);
      mesh.rotation.set(0, entry.rotationY || 0, 0);
      if (RC.parkedGround) RC.parkedGround.pose(mesh);
      mesh.visible = true;
      delete consumed[entryKey(entry)];
    } else if (mesh.parent) {
      mesh.parent.remove(mesh);
      /* a jacked traffic car leaves for good; the fleet respawns */
      disposeTree(mesh);
    }
  }

  /* ---------- per-frame ---------- */

  var raise = 0, hipShot = false;
  var upperBones = ['spine', 'armL', 'armR', 'elbowL', 'elbowR'];
  var basePose = null;

  /* Restore the gait before another pose (including a fall) takes over. */
  /* The hospital's standby ambulance: once it is wrecked or left far from
     its place, and after a while, it stands there again, as soon as he can
     see neither the wreck nor the place. */
  var RESTOCK = 45, lostFor = 0;

  function unseen(x, z) {
    var far = Math.hypot(x - state.pos.x, z - state.pos.z);
    var cam = RC.camera && RC.camera.camera;
    if (far < 80 || !cam) return false;
    var d = cam.getWorldDirection(new THREE.Vector3());
    return far > 250 || (x - cam.position.x) * d.x + (z - cam.position.z) * d.z < -10;
  }

  function restock(dt) {
    /* in a friend's town it is theirs to set out again */
    if (RC.lan && RC.lan.id && RC.lan.role === 'guest') return;
    var list = (RC.data && RC.data.parkedCars) || [];
    var e = list.find(function (p) { return p && p.standby; });
    var rec = e && consumed[entryKey(e)];
    var car = rec && rec.mesh;
    /* not while a friend has it */
    if (props.some(function (p) { return p.mesh === car && p.away; })) { lostFor = 0; return; }
    var call = RC.ambulanceJobs && RC.ambulanceJobs.state.phase;
    var lost = car && (!state.car || state.car.mesh !== car) &&
      !/^(going|lift|toDoors|load|carrying|unload|wheel)$/.test(call) &&
      (RC.car.health.state(car) !== 'ok' ||
        Math.hypot(car.position.x - e.x, car.position.z - e.z) > 40);
    lostFor = lost ? lostFor + dt : 0;
    if (lostFor < RESTOCK || !unseen(e.x, e.z) || !unseen(car.position.x, car.position.z)) return;
    /* never on top of whatever stands there now */
    var others = props.map(function (p) { return p.mesh.position; })
      .concat((RC.traffic && RC.traffic.vehicles) || [],
        (RC.police && RC.police.roadblocks) || [],
        ownStanding && RC.car.mesh ? [RC.car.mesh.position] : [],
        state.car && state.mode === 'driving' ? [state.pos] : []);
    if (others.some(function (o) { return Math.hypot(o.x - e.x, o.z - e.z) < 7; })) return;
    props.filter(function (p) { return p.mesh === car; }).forEach(removeProp);
    RC.car.health.reset(car);
    restoreTaken('parked', car, e);
    if (RC.lanStandby) RC.lanStandby.restocked();
    lostFor = 0;
    if (RC.car.refreshObstacles) RC.car.refreshObstacles();
  }

  function releaseGrip(keepHands) {
    if (!keepHands && rig && rig.grip) rig.grip(0, 0);
    if (!basePose) return;
    upperBones.forEach(function (name) { rig[name].quaternion.copy(basePose[name]); });
    basePose = null;
  }

  function poseGrip(dt) {
    var armed = RC.weapons && RC.weapons.state.equipped && !RC.combatInput.unarmed &&
      !(RC.arrest && RC.arrest.disarmed);
    var heavy = armed && RC.combatInput.heavy;
    if (heavy) armed = false;
    if (rig.pistol) rig.pistol.visible = !!armed;
    if (heavy) {
      basePose = {};
      upperBones.forEach(function (name) { basePose[name] = rig[name].quaternion.clone(); });
    }
    if (RC.weapons && RC.weapons.poseHeavy && RC.weapons.poseHeavy(heavy ? { rig: rig, figure: figure } : null)) return;
    if (!armed || !RC.models.pistol) {
      rig.grip(0, 0);
      raise = 0;
      hipShot = false;
      return;
    }
    var scale = 1 / figure.scale.x;
    if (!rig.pistol) {
      rig.pistol = RC.models.pistol(null, true, true);
      rig.pistol.scale.setScalar(scale);
      rig.elbowR.add(rig.pistol);
    }
    basePose = {};
    upperBones.forEach(function (name) { basePose[name] = rig[name].quaternion.clone(); });
    var age = RC.weapons.shotAgeMs;
    var aiming = RC.weapons.state.aiming, reload = RC.weapons.ammoState().reloading;
    if (aiming || reload || age >= 2750) hipShot = false;
    else if (!dt && age < 20) hipShot = true;
    var up = !reload && (aiming || hipShot);
    /* A quick shot between frames must already flash at the raised muzzle. */
    if (!dt && age < 20 && up) raise = 1;
    raise = clamp(raise + (up ? 5 : -4) * dt, 0, 1);
    var blend = smoothstep(0, 1, raise);
    var kick = blend * smoothstep(0, 32, age) * (1 - smoothstep(32, 190, age));

    var gun = rig.pistol;
    gun.userData.sighted = aiming && raise === 1;
    var aim = null;
    if (blend > 0) {
      aim = aiming ? RC.camera.aimRotation() : figure.getWorldQuaternion(new THREE.Quaternion());
      // Let the sights and the shot follow the same recovering wrist.
      var error = RC.models.playerInjury.aim;
      if (error && !otherPose()) {
        var sway = Math.sin(performance.now() * 0.014);
        aim.multiply(new THREE.Quaternion().setFromEuler(
          new THREE.Euler(-0.048 * error, 0.034 * error * sway, 0)));
      }
    }
    holdPistol(rig, gun, figure, blend, aim, kick, crouch ? crouch.amount : 0);
  }

  /* The arms and the pistol in them, his own and a friend's (lan/arms.js).
     aim: where it points in the world; blend: 0 at his side, 1 raised. */
  function holdPistol(rig, gun, figure, blend, aim, kick, low) {
    var scale = 1 / figure.scale.x;
    rig.grip(1, blend);
    /* at his side the gun arm swings and bends with the walk, much less
       than the free one, even flat out; raised it is held still */
    rig.armR.rotation.set(0.04 + clamp(rig.armR.rotation.x * (0.75 - 0.47 * blend), -0.38, 0.38), 0, 0.13);
    var bent = 0.12 + Math.min(0.75, 0.7 * rig.elbowR.rotation.x);
    /* down low the gun is held up off the ground */
    rig.elbowR.rotation.set(bent + (0.32 - bent) * blend + 1.25 * low, 0, 0);
    rig.spine.rotation.y += 0.025 * blend;
    rig.spine.rotation.x -= 0.05 * blend;
    /* lowered, the wrist keeps the muzzle to the ground however the arm is */
    var tipped = rig.armR.rotation.x + rig.elbowR.rotation.x + rig.spine.rotation.x;
    gun.rotation.set(-Math.PI / 2 - clamp(tipped, 0, 1.2) * (1 - blend), 0, 0);
    if (blend > 0) {
      aim = rig.spine.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(aim);
      var center = new THREE.Vector3(0, rig.armR.position.y, 0);
      var grip = new THREE.Vector3(0.035, 0.135, -0.445 + kick * 0.045).applyQuaternion(aim).add(center);
      /* Wrap the support fingers around the front of the firing hand. */
      var support = new THREE.Vector3(-0.051, -0.051, -0.063).applyQuaternion(aim).add(grip);
      RC.models.characters.reachGrip(rig.armL, rig.elbowL, rig.palmL, support, -1, blend, true);
      RC.models.characters.reachGrip(rig.armR, rig.elbowR, rig.palmR, grip, 1, blend);
      var wrist = rig.armR.quaternion.clone().multiply(rig.elbowR.quaternion).invert().multiply(aim);
      gun.quaternion.slerp(wrist, blend);
    }
    /* Anchor the heel of the closed hand inside the skinned palm. */
    gun.position.set(-0.013, 0.077, -0.011).multiplyScalar(scale).applyQuaternion(gun.quaternion)
      .add(rig.palmR).sub(rig.elbowR.position);
  }

  /* Giving up with the pistol in his hand: down it goes, then both empty
     hands up. Laid over the walk and the grip, and taken off first. */
  var surrender = null;

  function poseSurrender(dt) {
    var yields = !!RC.police && RC.police.surrendering;
    var active = RC.arrest.surrendering || yields;
    if (!surrender) {
      var gun = rig.pistol && rig.pistol.visible ? rig.pistol : null;
      /* told to by officers in cover, he raises empty hands too */
      if (!active || !gun && !yields) return;
      surrender = RC.models.surrenderPose.create({ rig: rig }, gun);
    }
    var drop = surrender.update(dt, active);
    if (drop) {
      rig.pistol.visible = false;
      RC.weapons.drop(drop.position, drop.quaternion, footY);
    }
    if (!active && surrender.weight === 0) surrender = null;
  }

  /* He walks; Shift, or the phone stick pushed right out, makes him run. */
  function footSpeed(keys, stick) {
    return keys.ShiftLeft || keys.ShiftRight || stick && stick.len >= 0.6 ? RUN_SPEED : WALK_SPEED;
  }

  function update(dt) {
    if (surrender) surrender.restore();
    if (fall || state.mode !== 'foot') surrender = null;
    releaseGrip(true);
    ensureInit();
    if (!scene || !state.pos) return;
    if (dt > 0.05) dt = 0.05;

    var injuryYaw = state.heading;
    var injury = RC.models.playerInjury.update(dt, injuryYaw);
    if (RC.hospital) RC.hospital.update(scene, state, dt);
    if (RC.hospitalFloors) RC.hospitalFloors.update(scene, state, dt);
    restock(dt);

    if (bail) {
      updateBail(dt);
      updateFleers(dt);
      return;
    }
    /* out of the seat: his arms and back are his own again */
    if (rig && rig.seated && (state.mode !== 'driving' || fall || RC.vehicleEntry.active)) {
      RC.models.driveByArm.rest(rig);
    }
    /* before the trip below: a stop may open the door in this very frame */
    if (state.mode === 'driving') watchHold();
    else pressed = 0, stopping = false;

    if (RC.vehicleEntry.active) {
      if (fall || RC.vehicleEntry.blockedByArrest()) RC.vehicleEntry.cancel();
      else {
        figure.visible = rig.body.visible = true;
        showHead(false);
        if (rig.pistol) rig.pistol.visible = false;
        if (contactShadow) contactShadow.visible = false;
        state.speed = 0;
        state.running = false;
        RC.vehicleEntry.update(dt, figure, rig, state, walk);
        /* broken off on the way out: he is in his seat again */
        if (!RC.vehicleEntry.active && state.mode === 'driving') {
          showFigure(false);
          syncTouchButton(false);
        }
        updateFleers(dt);
        return;
      }
    }
    if (RC.tankEntry) {
      RC.tankEntry.flee(dt);
      if (RC.tankEntry.active) {
        if (fall) RC.tankEntry.cancel();
        else {
          figure.visible = rig.body.visible = true;
          if (rig.pistol) rig.pistol.visible = false;
          if (contactShadow) contactShadow.visible = false;
          state.speed = 0;
          state.running = false;
          walk.rest();
          RC.tankEntry.update(dt, figure, rig, state);
          updateFleers(dt);
          syncTouchButton(false);
          return;
        }
      }
      RC.tankEntry.hint();
    }
    if (state.mode === 'passenger' || state.mode === 'tank') {
      updateFleers(dt);
      syncTouchButton({ text: 'Exit' });
      return;
    }
    if (fall || state.mode === 'driving') RC.guardFacing.reset();
    if (state.mode === 'driving') {
      /* mirror the car so consumers read one place; the shell drives */
      var car = RC.car && RC.car.state;
      if (car && car.pos) {
        if (!state.pos) state.pos = new THREE.Vector3();
        state.pos.copy(car.pos);
        state.heading = car.heading;
        state.speed = car.speed || 0;
        /* a taken car keeps its own mesh and colour: sync that mesh to
           the driving state (his own mesh is synced by car.js) */
        if (state.car && state.car.kind !== 'own' && state.car.mesh) {
          state.car.mesh.position.set(car.pos.x, car.pos.y || 0, car.pos.z);
          state.car.mesh.rotation.y = car.heading;
          RC.vehicleRoll.pose(state.car.mesh, car.pos, car.heading);
          /* Wheel spin and steer for a taken car are driven in car.js
             update (the same pattern as his own sedan), so nothing here. */
          /* A fitted cab keeps its real body in both views. Only a vehicle
             without one falls back to the starter interior in cockpit. */
          var inCockpit = RC.camera && typeof RC.camera.getMode === 'function' &&
            RC.camera.getMode() === 'cockpit';
          if (realCabin(state.car.mesh)) {
            state.car.mesh.visible = true;
            if (RC.car && RC.car.mesh) RC.car.mesh.visible = false;
          } else {
            state.car.mesh.visible = !inCockpit;
            if (RC.car && RC.car.mesh) RC.car.mesh.visible = inCockpit;
          }
        }
      }
      showDriver();
      RC.vehicleEntry.update(dt);
      updateFleers(dt);
      if (contactShadow) contactShadow.visible = false;
      syncTouchButton(true);
      return;
    }

    if (fall) {
      faceYaw = null;
      state.grounded = false;
      updateFall(dt);
      if (RC.camera && typeof RC.camera.update === 'function') {
        RC.camera.update(dt, {
          pos: state.pos, heading: state.heading,
          speed: 0, aim: false
        });
      }
      updateFleers(dt);
      syncTouchButton(false);
      return;
    }

    /* on foot */
    var inp = (RC.core && RC.core.input && RC.core.input.state) ?
      RC.core.input.state() : { steer: 0, throttle: 0, brake: 0 };
    var keys = (RC.core && RC.core.input && RC.core.input.keys) || {};
    var guarding = RC.combatInput.unarmed && RC.combatInput.guarding;
    var aiming = !RC.combatInput.unarmed && RC.weapons.state.aiming;
    var defensive = aiming || guarding;
    var fromX = state.pos.x, fromZ = state.pos.z;
    var target = 0;
    var stick = RC.core && RC.core.input && RC.core.input.touch &&
      RC.core.input.touch.stick;
    var gait = footSpeed(keys, stick);
    var camLook = RC.camera && typeof RC.camera.look === 'function' ?
      RC.camera.look() : null;
    var attackers = guarding && RC.melee ? RC.melee.opponents.filter(function (o) {
      return !o.who.down && !o.who.dead;
    }).map(function (o) { return o.root; }) : null;
    var assist = RC.guardFacing.update(dt, camLook && camLook.manual, attackers);
    var aimYaw = state.heading;
    if (defensive) {
      /* Aimed: he faces the reticle line (the camera's aim yaw) and
         moves relative to it — W/S along the aim, A/D strafes, the
         stick walks where it points seen from the aim camera. */
      if (inp.throttle) target = gait;
      else if (inp.brake) target = -BACK_SPEED;
      state.running = !!inp.throttle && gait === RUN_SPEED;
      if (camLook && typeof camLook.worldYaw === 'number') aimYaw = camLook.worldYaw;
      if (guarding && camLook && camLook.moveYaw !== null) aimYaw = camLook.moveYaw;
      steered = null;
      if (faceYaw === null) faced = false;
      if (faced) aimYaw += assist;
      faceYaw = aimYaw;
      if (stick) {
        target = gait;
        state.running = target === RUN_SPEED;
      }
    } else {
      if (faceYaw !== null) {
        faceYaw = null;
        if (!inp.throttle) state.speed = 0;
      }
      /* Free: he turns to the way pressed, seen from the camera, and
         walks there. A short push of the stick walks, a full one runs. */
      var ahead = stick ? stick.y : (inp.throttle ? 1 : 0) - (inp.brake ? 1 : 0);
      var right = stick ? stick.x : inp.steer || 0;
      state.running = false;
      if (ahead || right) {
        var off = Math.atan2(-right, ahead);
        var want = walkBasis(off, camLook, state.heading) + off;
        /* indoors the view does not come round by itself: holding a side
           would walk him in circles among the furniture */
        var indoors = RC.homes && RC.homes.active || RC.hospitalFloors && RC.hospitalFloors.active ||
          RC.hospital && RC.hospital.inLobby(state.pos) || RC.armyBunker && RC.armyBunker.inside(state.pos);
        var turned = RC.locomotion.turn(state.heading, want, Math.abs(state.speed), !!indoors, dt);
        state.heading = turned.heading;
        state.running = gait === RUN_SPEED;
        target = gait * turned.share;
        if (!indoors && RC.camera && typeof RC.camera.trail === 'function') {
          RC.camera.trail(Math.sin(off) * CAMERA_TRAIL * dt);
        }
      } else steered = null;
    }
    var stair = RC.homes && RC.homes.stairAt(fromX, fromZ) ||
      RC.hospitalFloors && RC.hospitalFloors.stairAt &&
      RC.hospitalFloors.stairAt(fromX, fromZ);
    /* One tread per weight transfer. Limit the approach too, including
       a diagonal strafe or a run arriving at the foot of the stairs. */
    var quickStair = state.running && !defensive && !state.crouch && !injury;
    var stairSpeed = stair && RC.models.bedStep.stairSpeed(stair, quickStair);
    if (stair) {
      target = clamp(target, -stairSpeed, stairSpeed);
      state.running = false;
    }
    /* he takes it slowly getting on and off a bed, and walking on one */
    if (!stair && RC.homes && RC.homes.active && target &&
        onBed(state.pos.x, state.pos.z, state.heading, target < 0 ? -1 : 1)) {
      target = clamp(target, -BACK_SPEED, WALK_SPEED * 0.75);
      state.running = false;
    }
    if (faceYaw !== null) {
      var turnA = Math.atan2(Math.sin(faceYaw - state.heading),
        Math.cos(faceYaw - state.heading));
      if (!faced) {
        state.heading += clamp(turnA, -AIM_TURN * dt, AIM_TURN * dt);
        faced = Math.abs(turnA) <= AIM_TURN * dt;
      } else state.heading = faceYaw;
    }
    state.speed = RC.locomotion.pace(state.speed, target, dt);

    if (state.crouch) {
      state.running = false;
      var limit = RC.models.playerCrouch.SPEED;
      state.speed = clamp(state.speed, -limit, limit);
    }
    if (stair) state.speed = clamp(state.speed, -stairSpeed, stairSpeed);
    if (defensive) {
      /* movement relative to the aim line: forward speed along it,
         steer strafes, the stick overrides with its own direction */
      var afx = -Math.sin(aimYaw), afz = -Math.cos(aimYaw);
      var arx = Math.cos(aimYaw), arz = -Math.sin(aimYaw);
      var mvX = afx * state.speed + arx * inp.steer * gait;
      var mvZ = afz * state.speed + arz * inp.steer * gait;
      if (stick) {
        var offA = Math.atan2(-stick.x, stick.y);
        var sa = aimYaw + offA;
        mvX = -Math.sin(sa) * state.speed;
        mvZ = -Math.cos(sa) * state.speed;
      }
      var pace = Math.sqrt(mvX * mvX + mvZ * mvZ);
      var limit = stairSpeed || RUN_SPEED;
      if (pace > limit) {   /* forward and sideways together is no faster */
        mvX *= limit / pace;
        mvZ *= limit / pace;
      }
      state.pos.x = clamp(state.pos.x + mvX * dt, -BOUNDS, BOUNDS);
      state.pos.z = clamp(state.pos.z + mvZ * dt, -BOUNDS, BOUNDS);
    } else {
      var fx = -Math.sin(state.heading), fz = -Math.cos(state.heading);
      state.pos.x = clamp(state.pos.x + fx * state.speed * dt, -BOUNDS, BOUNDS);
      state.pos.z = clamp(state.pos.z + fz * state.speed * dt, -BOUNDS, BOUNDS);
    }

    if (injury && !RC.arrest.active) {
      // Shorten the loaded stride more than the unloaded one. Scale
      // the combined input so strafing and the touch stick cannot bypass it.
      var loaded = walk && walk.feet.some(function (foot) { return foot.down && foot.side === injury.side; });
      var paceScale = (1 - injury.limp * (loaded ? 0.55 : 0.31)) * (1 - 0.76 * injury.stagger);
      var shove = stair || guarding || climb && climb.active ? 0 : dt * 0.52;
      var sin = Math.sin(injuryYaw), cos = Math.cos(injuryYaw);
      state.pos.x = clamp(fromX + (state.pos.x - fromX) * paceScale +
        shove * (cos * injury.across - sin * injury.forward), -BOUNDS, BOUNDS);
      state.pos.z = clamp(fromZ + (state.pos.z - fromZ) * paceScale +
        shove * (-sin * injury.across - cos * injury.forward), -BOUNDS, BOUNDS);
    }

    /* nobody runs doubled up */
    if (crouch && state.crouch) {
      var far = Math.hypot(state.pos.x - fromX, state.pos.z - fromZ);
      var most = RC.models.playerCrouch.SPEED * dt;
      if (far > most) {
        state.pos.x = fromX + (state.pos.x - fromX) * most / far;
        state.pos.z = fromZ + (state.pos.z - fromZ) * most / far;
      }
    }
    stopAtWalls({ x: fromX, z: fromZ }, state.pos);
    if (RC.gardenPools) RC.gardenPools.hold({ x: fromX, z: fromZ }, state.pos);
    if (RC.pedestrians && !(RC.homes && RC.homes.active) &&
        !(RC.hospitalFloors && RC.hospitalFloors.active)) {
      RC.pedestrians.meetPlayer({ x: fromX, z: fromZ }, state.pos, dt);
    }
    slidePastCars({ x: fromX, z: fromZ }, state.pos);
    if (fall) return;
    if (RC.homes) updateRoomLight();
    var gone = dt > 0 ? Math.hypot(state.pos.x - fromX, state.pos.z - fromZ) / dt : 0;
    if (gone < 0.3) state.speed = clamp(state.speed, -gone, gone);
    /* for the animation: how he really moved, after walls and cars */
    if (dt > 0) {
      state.travel = { x: (state.pos.x - fromX) / dt, z: (state.pos.z - fromZ) / dt };
      state.turnRate = Math.atan2(Math.sin(state.heading - injuryYaw),
        Math.cos(state.heading - injuryYaw)) / dt;
    }
    state.grounded = true;
    state.stair = stair || null;
    state.onStairs = !!(stair || RC.hospitalFloors && RC.hospitalFloors.stairs);

    /* stand on the ground under his feet — pavement, kerbs — eased
       over a few frames so stepping on and off a kerb does not pop */
    footY += (groundAt(state.pos.x, state.pos.z) - footY) *
      Math.min(1, FOOT_GROUND_LERP * dt);

    if (figure) {
      figure.position.copy(state.pos);
      figure.position.y = footY;
      /* all three angles: a turn left by the door would lay him underground */
      figure.rotation.set(0, state.heading, 0, 'XYZ');
      /* The walk sets every bone from the way he really went (still, face
         to a wall); poseGrip lays the pistol arms over it afterwards. */
      if (crouch) crouch.restore();
      if (injury && otherPose()) injury = null;
      if (walk) {
        /* the walk keeps to one level: another is climb's to step onto, and
           a swinging shoe would jump there as the walk first saw it */
        walk.step(dt, state.pos.x, footY, state.pos.z, state.heading, climb ? levelAt : groundAt, injury);
        state.steps = walk.landed;
      }
      /* shoulders first through a tight gap; aiming keeps them square */
      var tight = !aiming && RC.homes && RC.homes.narrow(state.pos, state.heading);
      twist += ((tight ? 1.15 : 0) - twist) * Math.min(1, 10 * dt);
      if (rig && twist > 0.01) rig.spine.rotation.y = twist;
      if (climb) {
        climb.step(dt, state.pos.x, footY, state.pos.z, state.heading, groundAt,
          RC.homes && RC.homes.clearHead, stair);
        if (RC.homes) RC.homes.press(dt, climb.active ? climb.feet : []);
      }
      /* state.crouch, .peek and .lean ask for it */
      if (crouch) {
        peekOver(dt, aiming && !stair);
        crouch.update(dt, { down: state.crouch && !stair && !(climb && climb.active), peek: state.peek,
          lean: state.lean, speed: gone });
      }
    }
    if (contactShadow) {
      contactShadow.visible = true;
      contactShadow.position.set(state.pos.x, footY + 0.015, state.pos.z);
      // As the weight shifts, keep the contact patch under the supporting foot.
      if (injury && walk && walk.feet[0].down !== walk.feet[1].down) {
        var planted = walk.feet[0].down ? walk.feet[0] : walk.feet[1];
        var load = 0.6 * Math.max(injury.limp, injury.stagger);
        contactShadow.position.x += (planted.x - state.pos.x) * load;
        contactShadow.position.z += (planted.z - state.pos.z) * load;
      }
    }

    /* Pose the wrist before the camera reads the slide anchors. */
    if (rig) poseGrip(dt);
    if (rig && injury && !(climb && climb.active)) injury.pose(rig);
    if (rig) poseSurrender(dt);
    if (RC.camera && typeof RC.camera.update === 'function') {
      /* on the hospital's floors his feet (footY) are on that floor, while
         pos.y may still be the street's */
      var up = RC.hospitalFloors && RC.hospitalFloors.active ||
        RC.farm && RC.farm.upstairs ? footY - state.pos.y :
        RC.homes ? RC.homes.height() : 0;
      RC.camera.update(dt, {
        pos: up ? new THREE.Vector3(state.pos.x, state.pos.y + up, state.pos.z) : state.pos,
        heading: faceYaw !== null ? faceYaw : state.heading,
        speed: state.speed, aim: aiming, guarding: guarding,
        /* up on a bed: look that much higher, to keep his head in view */
        lift: RC.homes && RC.homes.active ?
          footY - RC.homes.active.shell.userData.floorY - up : 0
      });
    }

    /* his parked car follows what he refits from on foot */
    if (RC.alignment) props.forEach(function (p) { if (p.kind === 'own') RC.alignment.show(p.mesh, 'own'); });
    RC.vehicleEntry.update(dt);
    updateFleers(dt);
    syncTouchButton(action());
  }

  return {
    init: init,
    stopAtWalls: stopAtWalls,
    runSpeed: RUN_SPEED,
    makeContactShadow: makeContactShadow,
    lightFigure: lightFigure,
    sumLamps: sumLamps,
    enter: enter,
    offered: action,
    atFreeCruiser: atFreeCruiser,
    exit: exit,
    update: update,
    pilot: pilot,
    reset: reset,
    syncTouchButton: syncTouchButton,
    poseArrest: poseArrest,
    injure: injure,
    bleed: bleed,
    poseRide: poseRide,
    posePulled: posePulled,
    knockDown: knockDown,
    fallFrom: fallFrom, fallOn: fallOn, layFall: layFall,
    /* his figure and its bones, for fist fights (melee.js) */
    get body() { return rig && figure ? { rig: rig, figure: figure } : null; },
    get surrendering() { return !!surrender; },
    get handsUp() { return !!surrender && surrender.handsUp; },
    /* true from the blast until he stands again */
    get down() { return !!fall; },
    /* the fall under way, for friends to see (lan/motion.js) */
    get fallen() { return fall; },
    state: state,
    clearCrouch: clearCrouch,
    toggleCrouch: toggleCrouch,
    crouch: function () { return crouch; },
    /* Read-only diagnostic for the HUD's out-of-range enter hint: true
       when any enterable car is within ENTER_RADIUS right now, or a
       front door, and always inside a house. The phone
       Enter button hides itself out of range (syncTouchButton above);
       the desktop key has no such guard, so the HUD asks here. */
    carInReach: function () {
      return !!((RC.homes && RC.homes.active) || (RC.tankEntry && RC.tankEntry.active) || action());
    },
    place: place,
    /* one step on foot as the walls allow; changes `to` */
    walk: stopAtWalls,
    floor: groundAt,
    ride: ride,
    take: take,
    stolen: stolen,
    flee: flee,
    unride: unride,
    board: board,
    alight: alight,
    loosen: loosen,
    lay: lay, burn: burn, stow: stow, parkedAt: parkedAt,
    seatRider: seatRider, unseatRider: unseatRider,
    standBack: standBack,
    unattended: unattended, retire: retire,
    touch: isTouchDevice,
    holdPistol: holdPistol,
    syncPistolPose: function () {
      if (state.mode === 'foot' && rig && !fall) {
        releaseGrip();
        poseGrip(0);
        if (basePose && !otherPose()) RC.models.playerInjury.pose(rig);
      }
    },
    hideBody: function (on) {
      if (figure) figure.traverse(function (o) { if (o.isSkinnedMesh) o.visible = !on; });
    },
    /* the gun at his eye: the pistol, or the long one in his hands */
    get heldPistol() {
      if (state.mode !== 'foot' || !rig) return null;
      if (rig.pistol && rig.pistol.visible) return rig.pistol;
      var long = RC.weapons && RC.weapons.heldGun;
      return long && long.parent === rig.spine && RC.combatInput.heavy ? long : null;
    },
    /* live getter: restoreRound reassigns the array on round reset */
    get props() { return props; }
  };
})()