/* Real Car — car: the player sedan (RC.models.sedan) and its driving
 * physics, tuned by RC.data.tuning.car and RC.data.physicsTuning.
 *
 * Interface: RC.car = { init(scene), reset(pos, heading),
 * update(dt, input), state, mesh, maxSpeed } plus setCockpitView(bool)
 * used by the camera module. state = { pos: THREE.Vector3, heading,
 * speed (m/s, negative = reversing), rpm, gear (1..5) } plus steer and
 * throttle echoes of the last input. input = { steer (-1..1, +1 = right),
 * throttle (0/1), brake (0/1) } as RC.core.input.state() produces.
 *
 * HEADING CONVENTION (consumers must match): state.heading is the car
 * root's rotation.y. The models face -Z at rotation 0, so the forward
 * vector is (-sin h, -cos h) and heading 0 faces north (-Z) — the same
 * convention as RC.data.pois start.headingVector { x: 0, z: -1 }.
 * world.startPose() must return headings in this convention.
 *
 * Physics (engine defaults mirror js/data/tuning.js):
 * - Full throttle follows accelCurve (knots [speedMps, accelMps2],
 *   linear interpolation); speed is capped at maxSpeed. 0-50 km/h in
 *   about 6 s per the curve.
 * - Service brakes build pressure and share tyre grip with steering.
 *   A fresh brake press at rest selects reverse. Holding a stop
 *   keeps the brakes on, including after a collision.
 * - The steering rack feeds the two axles in tyre-forces.js. Their
 *   forces integrate forward, lateral and yaw velocity, including drag.
 * - Automatic gearbox, its own for each kind of vehicle: gears, ratios,
 *   shift points and revs come from js/transmission.js.
 *   exposed in state for the HUD and the engine audio; wheelspin
 *   adds its slip speed so flooring it from rest revs the engine.
 * - Body attitude (js/body-attitude.js): roll up to bodyRoll degrees
 *   (4) towards the outside of a turn, and a damped pitch spring
 *   driven by longitudinal load — the nose dives under braking and
 *   lifts under hard acceleration with a small overshoot that reads
 *   as suspension bounce. The cabin moves with the body.
 * - state.slip reports tyre slip and sideways motion to skid audio.
 *   Wheel angles and engine speed follow the actual axle speeds.
 * - Tyre marks and smoke: while the player's own sedan is visibly
 *   driven on paved ground, sliding wheels leave recycled ribbon
 *   marks and a fixed pool of smoke puffs through RC.models.skid
 *   (front wheels under wheelspin, rear wheels under a handbrake or
 *   power slide); grass takes neither. The module's shared maps are
 *   painted at init and never disposed.
 * - Crash damage visuals: a reported impact at 3 m/s or more leaves a
 *   dent decal on the player's car and on a rammed traffic car, at
 *   4 m/s a masonry mark on a building wall, and at 7 m/s the wheel
 *   nearest the contact hides and a shared-geometry clone tumbles to
 *   rest. The player's own sedan also gives way where it was hit: at
 *   5 m/s a door, the hood, the trunk lid or the bumper comes loose, at
 *   7 m/s or when hit again it falls off (models/sedan-parts.js).
 *   Artwork (decals dentTexture/impactTexture, vehicles
 *   crashPart) is built once at init — part models merged to one mesh
 *   per material, clones sharing geometry and materials — and capped
 *   (6 dents, 10 wall marks, 8 falling parts); round resets clear
 *   everything and restore wheels and panels. Light bumps leave no mark.
 * - Horn (H): edge-polled from the raw key map (core.js input.state()
 *   only produces steer/throttle/brake) and forwarded to
 *   RC.audio.horn(down); the synth enforces the min/max press.
 * - Impacts: static obstacles (building, barn, silo, tree and fence
 *   footprints via userData.size under the world root, parked cars,
 *   plus the road-closed barriers) are collected once (a tree is solid at its trunk only,
 *   the car pushes through the leaves); moving traffic
 *   footprints are rebuilt each frame from RC.traffic.vehicles. Oriented bodies sweep against fixed
 *   surfaces in short steps and share the vehicle impulse solver.
 *   Every other vehicle has its mass and takes part: traffic, wrecks,
 *   block cars, parked cars and those the player left. One that is hit
 *   slides and turns until its tyres catch it, and hits the next one in
 *   turn. Then its driver, if it has one, steers back to the lane.
 * - Ride height: the car rides at the height of the ground below it. A
 *   ray straight down under each wheel, tested against the raised
 *   pavement meshes (userData.kind 'sidewalk' from RC.roads.build —
 *   kerb strips and corner arcs) and the backdrop hill ridges (LOD
 *   groups named 'hill-ridge'), samples the ground under all four
 *   wheels. The body takes the plane through the samples — mean
 *   height, roll from the left/right averages, pitch from the
 *   front/back averages — and each wheel keeps its own residual
 *   offset from that plane, so no wheel ever floats or sinks: two
 *   wheels on the kerb lean the body, all four on it ride level at
 *   kerb top. The approach is smoothed so the climb reads as
 *   suspension travel, and the contact shadow stays flat on the
 *   ground. Road ribbons, junction patches, gravel shoulders and grass
 *   sit within 2.5 cm of y=0 and keep the old height; trees, buildings
 *   and fences are not ground and stay unsampled.
 *
 * Visuals: the exterior is RC.models.sedan() (wheels spin with speed
 * and the front wheels steer, via their userData). The cockpit
 * interior (RC.models.cockpit dashboard/wheel/seat/frame, pre-positioned
 * around the driver eye at tuning camera.cockpitEye) is a child of the
 * same root, hidden in chase view; setCockpitView(true) swaps them and
 * the steering wheel follows the input. userData.size is deliberately
 * not read here (shape pin: {x, z, height}; the model file converts
 * separately) — all dimensions come from tuning and the models'
 * own userData.
 *
 * Classic script, self-registers on window.RC, touches THREE only
 * inside function bodies. No external assets.
 */
window.RC = window.RC || {};
RC.car = (function () {
  'use strict';

  var DEFAULTS = {
    maxSpeed: 50,
    accelCurve: [
      [0, 2.75], [5, 2.47], [10, 2.19], [13.89, 1.9],
      [20, 1.52], [30, 1.05], [40, 0.9], [50, 0.5]
    ],
    brakeDecel: 8.5,
    steerLowSpeed: 1.8,
    steerHighSpeed: 0.55,
    bodyRoll: 4
  };

  /* Reverse gear by weight: [up to kg, pull m/s^2, top m/s]. A motorbike
     has none and is only paddled back. */
  var REVERSE = [
    [500, 0.8, 1.5],                /* motorbike */
    [1800, 2.4, 9],                 /* cars */
    [3500, 1.9, 7.5],               /* police cruiser, van */
    [8000, 1.5, 6],                 /* ambulance */
    [Infinity, 1.1, 4.5]            /* fire engine */
  ];
  var REVERSE_PAUSE = 0.35;         /* s held at a stop until it selects R */
  var IDLE_RPM = 700;
  var gearbox, wheelSpeed = 0;      /* the running box; m/s at the tyres */
  var physics = RC.data.physicsTuning;
  var DEG = Math.PI / 180;
  var SLIP_V_FLOOR = 2;             /* m/s denominator floor for the slip ratio */
  var SLIP_MAX = 1.5;               /* cap on the reported slip ratio */
  var CAR_RADIUS = 1.05;            /* collision circle radius, m */
  var CAR_AXLE = 1.25;              /* circle offset from center along heading, m */
  var SUBSTEP_MAX_DIST = 0.18;      /* m, limit travel of the outer corner */
  var CRASH_MIN_IMPACT = 1.2;       /* m/s into the wall before a sound */
  var CRASH_REPORT_GAP = 0.3;       /* s between crash reports in one contact */
  var CRASH_FULL_IMPACT = 14;       /* m/s into the wall mapping to intensity 1 */
  var HEALTH_MAX = 100;             /* health points every car starts with */
  var BURN_TIME = 12;               /* s from catching fire to the explosion */
  var SMOKE_TIME = 3.5;             /* s of thick smoke before the first flames */
  var SPREAD_TIME = 5;              /* s the flames then take to their full size */
  var SMOKING_AT = 35;              /* health below which a car visibly smokes */
  var NEAR_FIRE = 8;                /* m a man on foot is told to get clear: the blast */
  var COLLISION_DAMAGE_PER_MS = 1.5; /* health points per m/s of impact above CRASH_MIN_IMPACT */
  var COLLISION_DAMAGE_MAX = 20;    /* cap on one reported impact's health damage */
  var TRUNKS = { tree_round: 0.34, tree_conifer: 0.22, tree_fruit: 0.21 };
  var POLE_HALF = 0.25;             /* m, solid half width of a lamppost or traffic light: the base, not the arm */
  var CRASH_GAP = 0.3;              /* s between crash reports with one vehicle */
  var SIDE_TURN_RATE = 0.9;         /* rad/s, the deflection eases in, not one frame */
  var sideTurn = 0;                 /* rad of deflection still to turn */
  var sprayTimer = 0;               /* s until the next tyre-spray emission */
  var POLICE_HIT_TURN = 0.35;       /* rad the nose swings on a takedown's first touch */
  var POLICE_HIT_SPEED_LOSS = 0.15; /* share of speed a takedown hit takes */
  var POLICE_HIT_SOUND = 0.5;       /* crash intensity of the takedown hit */
  var CRASH_SEEN = 60;              /* m, dents and noise of a crash between others */
  var STAND_GRIP = 3;               /* m/s^2, brakes of a standing car against a push */
  var HIT_BRAKE = 7;                /* m/s^2, a driver who was hit and sees the next car */
  var SLIDE_STEP = 0.25;            /* m a sliding car moves between two looks */
  var SLIDE_STEPS = 12;
  var turning = 0;                  /* rad/s the car turned in the last frame */
  /* Vehicles still skidding from a crash. Each carries v.skid =
     { vx, vz, yawRate }: traffic.js moves it by that instead of by its
     driver, and slideVehicles lets the tyres rub it off. */
  var skidding = [];
  var GROUND_LERP = 10;             /* 1/s ride-height smoothing toward the ground below */
  /* each surface's dry friction in physicsTuning.grip */
  var DRY_GRIP = { asphalt: 'asphaltDry', concrete: 'concrete', gravel: 'gravel', grass: 'grass' };
  var WHEEL_TRACK = 0.75;           /* half track, m: fallback ground-sample offset */

  var tuning = DEFAULTS;
  var root = null;
  var bodyTilt = null;
  var lightsRig = null;         /* the beams' own rig, under the scene */
  var exterior = null;
  var sedanSize = null;
  var interior = null;
  var wheelSpin = null;
  var wheels = [];
  var ownSedan = null;
  var updateLights = null;
  /* the car at the wheel and the sedan's own brake lamps */
  var atWheel = { brakeLamps: [] }, ownTails = [];
  var signals = null;        /* his own car's other tail lamps (models/sedan.js) */
  var shadowGround = 0;
  var gaugeUpdate = null;       /* cockpit dashboard userData.updateGauges */
  var driverPose = null;        /* cockpit driver: feet on the pedals, arms */
  var cockpit = false;
  var fitted = null;            /* the cockpit in his own car's body */
  var wheelAngle = 0;           /* road wheel, degrees right */
  var tyres = RC.tyreForces.create();
  var chassisTune = null;
  var tyreCar = null, wheelbase, tyreRadius, mass, chassis;
  var brakeHeld = false, reversing = false;
  var pedalIn = 0;               /* how far the engine has answered the throttle */
  var stopHeld = 0, shunted = false;    /* of the brake press going on */
  var latVel = 0;               /* lateral slide velocity, m/s, + = right */
  var canTip = false, sideGround = null;  /* js/vehicle-roll.js */
  var sliding = false;          /* rear tyres sliding */
  var hornDown = false;
  var obstacles = null;         /* static footprints, built lazily */
  var parked = [];
  var signalPosts = null;       /* the instanced traffic lights, see nearbySolids */
  /* Movable solid props registered by other modules (the mission
     ambulance): tested per frame from their mesh's live pose, the same
     way the player's standing cars are. */
  var dynamicStatics = [];
  function addDynamicStatic(mesh) {
    if (!mesh) return;
    for (var i = 0; i < dynamicStatics.length; i++) {
      if (dynamicStatics[i].mesh === mesh) return;
    }
    dynamicStatics.push({ mesh: mesh });
  }
  function removeDynamicStatic(mesh) {
    for (var i = dynamicStatics.length - 1; i >= 0; i--) {
      if (dynamicStatics[i].mesh === mesh) dynamicStatics.splice(i, 1);
    }
  }
  var KERB_CELL = 8;            /* metres per sidewalk lookup cell */
  var kerbGrid = null, ridgeGrid = null;
  var kerbRamps = [], rampHits = [];
  var groundRidge = false;      /* last groundHeight winner came from a hill ridge */
  var groundGrass = false;      /* last frame's wheels stood on soft grass */
  var groundRay = null, groundHit = null;
  var terrainRoll = 0, terrainPitch = 0;   /* smoothed body lean, rad */
  var contactShadow = null;     /* the model's blob, kept flat on the ground */
  var shadowOnHill = false;     /* shadow lies on the slope when the ground is ridge */
  var wheelRest = [];           /* per wheel: local x/z, rest y, radius, node */
  var sedanRest;                /* own wheel positions before suspension travel */
  var wheelH = [];              /* ground height under each wheel */
  var wheelRidge = [];          /* per wheel: the winning ground was a hill ridge */
  var shadowQ = null, shadowQParent = null, shadowQWant = null, shadowE = null;
  var lastCrashReport = -1;
  var fixedContacts = new Set();
  var lastOdoPos = null;        /* previous frame pos, for the odometer */
  /* Tyre marks and wheelspin smoke (RC.models.skid when loaded). Marks
     are recycled ribbon pieces in a fixed ring; smoke is a fixed puff
     pool. Both share the module's painted maps — never dispose a map. */
  var skidScene = null, skidApi = null, skidNight = null;
  var puffPool = [], puffNext = 0, puffWait = 0, puffThin = false, warmMark = null;
  var markPool = [], markNext = 0;
  var markPts = [[], [], [], []], markLen = [0, 0, 0, 0];
  var PUFF_COUNT = 64, PUFF_LIFE = 0.9, PUFF_OPACITY = 0.5;
  var MARK_COUNT = 48, MARK_WIDTH = 0.24;
  /* Crash damage visuals, wired from the models' artwork (decals
     dentTexture, wall-impact.js, vehicles crashPart). Everything is
     built once at init and shared: decal meshes reuse one plane
     geometry and a few materials, part clones share merged geometry
     and the model's own materials, so a loose wheel costs one draw
     call per material instead of twenty. */
  var dentMats = [], impactMats = [], decalGeo = null, partModels = null;
  var WHEEL_DENT_RADIUS = 1.1;   /* m around a missing wheel */
  var dents = [], wallMarks = [], parts = [], lostPivots = [];
  var SCUFF_IMPACT = 2, DENT_IMPACT = 3, MARK_IMPACT = 4, DETACH_IMPACT = 7;   /* m/s into the obstacle */
  var DENT_MAX = 6, MARK_MAX = 10, PART_MAX = 8;
  /* Wall marks, m: wide and half as high, the bigger one where it fits;
     lower edge above the plinth, about where the bumper hits; how far
     from the contact a mark may be. */
  var MARK_SIZES = [1, 0.7], MARK_LOWS = [0.4, 0.3, 0.5], MARK_REACH = 1.2;
  var PART_GRAVITY = 9.8, WHEELS_LOST_MAX = 2;
  /* The own sedan's doors, hood, trunk lid and bumper (sedan-parts.js).
     A hit loosens the panel on its side of the car, a harder one tears it
     off. open: how a loose one hangs, about its hinge; lie: the turn about
     Z that puts it on the ground with the painted side up. */
  /* Only the energy above a parking knock works on the fasteners.
     Keep it local to the struck panel, independent of debris and wheels. */
  var MOUNT_YIELD = 4 * 4;
  var MOUNT_LOOSE = 13 * 13 - MOUNT_YIELD;
  var MOUNT_BREAK = 21 * 21 - MOUNT_YIELD;
  var PANELS = {
    bumper: { axis: 'z', open: 0.13, lie: 0 },
    hood: { axis: 'x', open: 0.32, lie: 0 },
    trunk: { axis: 'x', open: -0.6, lie: 0 },
    doorLeft: { axis: 'y', open: -0.6, lie: -Math.PI / 2 },
    doorRight: { axis: 'y', open: 0.6, lie: Math.PI / 2 }
  };
  var PANELS_AT = { front: ['bumper', 'hood'], rear: ['trunk'],
    left: ['doorLeft'], right: ['doorRight'] };
  var takenPanels = new Map();
  var HANGS = 1, GONE = 2;   /* a panel's state, as conditionOf() tells it */
  var panels = null;            /* name -> { pivot, center, half, hangs } */
  var swingT = 0;
  var WHEEL_LIE = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);

  var state = {
    pos: null,
    heading: 0,
    speed: 0,
    groundSpeed: 0,
    rpm: IDLE_RPM,
    odometer: 0,         /* meters driven this session, pos-delta sum */
    gear: 1,
    steer: 0,
    throttle: 0,
    slip: 0,
    wheelSlip: 0,
    grassFraction: 0,    /* 0..1, the share of the tyres on grass */
    handbrake: false,
    contact: false
  };

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  /* Raw key poll for controls core.js input.state() does not produce
     (handbrake, horn) — same seam the HUD action buttons use. */
  function keyDown(name) {
    var map = RC.data && RC.data.inputMap && RC.data.inputMap.keys;
    var codes = map && map[name];
    var keys = RC.core && RC.core.input && RC.core.input.keys;
    if (!codes || !keys) return false;
    for (var i = 0; i < codes.length; i++) if (keys[codes[i]]) return true;
    return false;
  }

  /* Static obstacle footprints, collected once from the world subtree
     (moving traffic is added to the scene directly and stays out; it is
     tested per frame in resolveVehicles). Included: buildings (named
     factories in models/buildings.js), the farm buildings, trees and
     fences (models/nature.js — all carry userData.size), parked cars
     (any vehicle carries userData.wheels), the road-closed barriers,
     the backdrop hill ridges (from their world bounds) and the batched
     lampposts (from the pole records the batch keeps). Traffic lights
     are tested per frame instead (nearbySolids). Excluded on
     purpose: the backdrop treeline and the pond (water, not solid). */
  var BUILDING_NAMES = {
    hospital: 1, shop: 1, blueHouse: 1, station: 1,
    'airport-terminal': 1, 'control-tower': 1, airportHangar: 1, clinic: 1, house: 1, home: 1, 'cash-and-carry': 1,
    'garage-wall': 1, outbuilding: 1
  };
  var NATURE_NAMES = {
    barn: 1, silo: 1, fence: 1, rail_stop: 1, guardrail: 1,
    bollard: 1, hydrant: 1, litterBin: 1, signPost: 1,
    tree_round: 1, tree_conifer: 1, tree_fruit: 1
  };

  /* What stands on the porch of a home, in front of the wall, as boxes in
     the frame of the house: [middle x, from the front wall, half x, half z,
     optional section index in buildingDamage’s railings].
     The bungalow has a railing on each side of the steps, the farmhouse
     two along its porch and one at the end. The posts of all homes come
     from js/models/structural-parts.js. */
  var PORCHES = {
    bungalow: [[-3.6, 1.65, 1.1, 0.03, 0], [3.6, 1.65, 1.1, 0.03, 1]],
    farmhouse: [[2.6, 1.85, 1.0, 0.03, 0], [4.85, 1.85, 1.05, 0.03, 1], [5.95, 0.93, 0.03, 0.83, 2]]
  };

  function buildObstacles() {
    var scene = root && root.parent;
    var world = scene && scene.getObjectByName ? scene.getObjectByName('world') : null;
    if (!world) return;                       /* world not built yet: retry */
    obstacles = [];
    parked.length = 0;
    signalPosts = null;
    scene.updateMatrixWorld(true);
    var wp = new THREE.Vector3();
    var wq = new THREE.Quaternion();
    var we = new THREE.Euler();
    world.traverse(function (o) {
      var hx = 0, hz = 0;
      if (o.userData && o.userData.down) return;       /* knockdown.js */
      if (o.userData && Array.isArray(o.userData.poles)) {
        /* Lamps and signs can share a mesh. Each pole record gives
           the world coordinates of one solid base. */
        for (var pi = 0; pi < o.userData.poles.length; pi++) {
          var pole = o.userData.poles[pi];
          if (!pole || !Number.isFinite(pole.x) || !Number.isFinite(pole.z)) continue;
          obstacles.push({
            x: pole.x, z: pole.z, cos: 1, sin: 0,
            hx: POLE_HALF, hz: POLE_HALF,
            bound: Math.sqrt(2 * POLE_HALF * POLE_HALF) + CAR_AXLE + CAR_RADIUS + 1,
            obj: o
          });
        }
      }
      if (o.name === 'trafficLight-static') {
        signalPosts = o;
        return;
      }
      if (o.name === 'hill-ridge' && o.userData.hillCorner) {
        /* A bent ridge: five boxes along its 25 m bend, because one box
           around it would also stop the car on the open grass inside.
           The straight ridges beside it cover its two ends. */
        for (var bi = 0; bi < 5; bi++) {
          var turn = o.rotation.y + (bi + 0.5) * Math.PI / 10;
          obstacles.push({
            x: o.position.x + 25 * Math.sin(turn), z: o.position.z + 25 * Math.cos(turn),
            cos: Math.cos(turn), sin: Math.sin(turn), hx: 4, hz: 13.25,
            bound: Math.hypot(4, 13.25) + CAR_AXLE + CAR_RADIUS + 1,
            obj: o
          });
        }
        return;
      }
      if (o.name === 'hill-ridge') {
        /* Hill segments stand at rotations 0 or PI/2 (world.js
           buildHillRing), so the world AABB is the exact oriented
           footprint; register it axis-aligned. Every band shares one
           crest, so the union box is the ridge itself. */
        var box = new THREE.Box3().setFromObject(o);
        var bhx = (box.max.x - box.min.x) / 2, bhz = (box.max.z - box.min.z) / 2;
        if (!(bhx > 0) || !(bhz > 0)) return;
        obstacles.push({
          x: (box.min.x + box.max.x) / 2, z: (box.min.z + box.max.z) / 2,
          cos: 1, sin: 0, hx: bhx, hz: bhz,
          bound: Math.sqrt(bhx * bhx + bhz * bhz) + CAR_AXLE + CAR_RADIUS + 1,
          obj: o
        });
        return;
      }
      if (o.userData.solids) {
        /* it says itself what of it is solid, in its own coordinates */
        var facing = we.setFromQuaternion(o.getWorldQuaternion(wq), 'YXZ').y;
        o.userData.solids.concat(o.userData.leaves || []).forEach(function (b) {
          var at = o.localToWorld(new THREE.Vector3(b.x, 0, b.z));
          obstacles.push({ x: at.x, z: at.z, cos: Math.cos(facing), sin: Math.sin(facing), hx: b.hx, hz: b.hz,
            bound: Math.hypot(b.hx, b.hz) + CAR_AXLE + CAR_RADIUS + 1, obj: null, door: b });
        });
        return;
      }
      if (o.name === 'gantry') {
        /* Only the two concrete feet reach the road. */
        [-10, 10].forEach(function (x) {
          var foot = o.localToWorld(new THREE.Vector3(x, 0, 0));
          obstacles.push({ x: foot.x, z: foot.z, cos: 1, sin: 0, hx: 0.35, hz: 0.35,
            bound: 4, obj: o });
        });
        return;
      }
      if (o.name === 'road-closed-barrier') {
        hx = 7.7; hz = 0.35;
      } else if ((BUILDING_NAMES[o.name] || NATURE_NAMES[o.name]) &&
                 o.userData && o.userData.size) {
        hx = o.userData.size.x / 2;
        hz = o.userData.size.z / 2;
        /* a car pushes through leaves and stops at the trunk */
        if (TRUNKS[o.name]) hx = hz = TRUNKS[o.name] * o.scale.x;
        if (o.name === 'signPost') hx = hz = 0.095;
      } else if (o.userData && o.userData.wheels !== undefined && o.userData.size) {
        hx = o.userData.size.x / 2;
        hz = o.userData.size.z / 2;
      } else {
        return;
      }
      if (!(hx > 0) || !(hz > 0)) return;
      o.getWorldPosition(wp);
      o.getWorldQuaternion(wq);
      we.setFromQuaternion(wq, 'YXZ');
      var rot = we.y;
      if (o.userData.solidZ) {
        wp.x += Math.sin(rot) * o.userData.solidZ;
        wp.z += Math.cos(rot) * o.userData.solidZ;
      }
      function solid(x, z, hx, hz, obj) {
        obstacles.push({
          x: x, z: z,
          cos: Math.cos(rot), sin: Math.sin(rot),
          hx: hx, hz: hz,
          bound: Math.sqrt(hx * hx + hz * hz) + CAR_AXLE + CAR_RADIUS + 1,
          round: obj && (TRUNKS[obj.name] || obj.name === 'silo' || obj.name === 'control-tower'),
          obj: obj
        });
      }
      o.userData.breachFirst = null;    /* see vehicle-breach.js */
      var walls = o.name === 'home' && RC.structuralParts ? RC.structuralParts.walls(o) : null;
      if (walls) {
        walls.forEach(function (b) {
          var middle = o.localToWorld(new THREE.Vector3(b.x, 0, b.z));
          solid(middle.x, middle.z, b.hx, b.hz, o);
        });
      }
      if (RC.models.canopyParts && RC.models.canopyParts.owns(o) && !(o.parent && o.parent.isLOD)) {
        RC.models.canopyParts.posts(o).forEach(function (p, i) {
          var at = o.localToWorld(new THREE.Vector3(p.x, 0, p.z));
          solid(at.x, at.z, p.r, p.r, null);
          var piece = obstacles[obstacles.length - 1];
          piece.porch = o;
          piece.post = i;
        });
      }
      var recess = o.userData.recess;
      if (recess) {
        /* One footprint for the LOD, with two short returns beside the
           doors. The rear step and the vehicle body see the same faces. */
        if (o.parent && o.parent.isLOD) return;
        var width = hx + recess.plinth, depth = hz + recess.plinth;
        var cut = recess.depth + recess.plinth;
        var wing = (width - recess.halfWidth) / 2;
        function section(x, z, halfX, halfZ) {
          var center = o.localToWorld(new THREE.Vector3(x, 0, z));
          solid(center.x, center.z, halfX, halfZ, o);
        }
        section(0, -cut / 2, width, depth - cut / 2);
        section(wing - width, depth - cut / 2, wing, cut / 2);
        section(width - wing, depth - cut / 2, wing, cut / 2);
        return;
      }
      if (!walls) solid(wp.x, wp.z, hx, hz, o);
      if (o.userData.wheels !== undefined) parked.push(obstacles[obstacles.length - 1]);
      if (o.name === 'airport-terminal') {
        [-2, 2].forEach(function (z) {
          /* the shell's front is the west side (js/models/airport-rooms.js) */
          var post = o.localToWorld(new THREE.Vector3(z, 0, hz + o.userData.canopy.depth - 0.15));
          solid(post.x, post.z, 0.09, 0.09, null);
        });
      }
      if (o.name === 'home' && PORCHES[o.userData.kind]) {
        PORCHES[o.userData.kind].forEach(function (b) {
          var at = o.localToWorld(new THREE.Vector3(b[0], 0, o.userData.plan.front.z + b[1]));
          /* no obj: a hit here leaves no mark on the wall behind */
          solid(at.x, at.z, b[2], b[3], null);
          var piece = obstacles[obstacles.length - 1];
          piece.porch = o;
          piece.rail = b[4];
        });
      }
      if ((o.name === 'home' || o.name === 'house') && RC.structuralParts) {
        RC.structuralParts.posts(o).forEach(function (p, i) {
          if (p.hung) return;        /* over any bumper */
          var at = o.localToWorld(new THREE.Vector3(p.x, 0, p.z));
          solid(at.x, at.z, p.r, p.r, null);
          var piece = obstacles[obstacles.length - 1];
          piece.porch = o;
          piece.post = i;
        });
      }
    });
  }

  /* Raised ground meshes collected once from the world subtree: kerb
     strips and corner arcs (RC.roads.build tags them userData.kind
     'sidewalk'), porches, steps and platforms of the buildings and the
     backdrop hill ridges (LOD groups named 'hill-ridge'). Every other driveable surface (road ribbons,
     junction patches, gravel shoulders, grass) sits within 2.5 cm of
     y=0, so only these change the height the car rides at. */
  var STEP_MAX = 0.35;          /* m: flat building parts up to here are ground */

  /* The building this mesh belongs to, or null. Of a building with bands
     only the near one counts, whichever the camera shows. */
  function buildingOf(o, world) {
    for (var part = o, p = o.parent; p && p !== world; part = p, p = p.parent) {
      if (BUILDING_NAMES[p.name] || p.userData.floorY !== undefined) {
        if (!p.isLOD) {
          if (p.parent && p.parent.isLOD) continue;
          return p;
        }
        return part === p.levels[0].object ? p : null;
      }
    }
    return null;
  }

  function buildKerbGrid() {
    var scene = root && root.parent;
    var world = scene && scene.getObjectByName ? scene.getObjectByName('world') : null;
    if (!world) return;                       /* world not built yet: retry */
    kerbGrid = {};
    ridgeGrid = {};
    /* The ray starts above the tallest ridge crest (12 m) and reaches
       past y=0, so a wheel under a hill slope still finds its surface. */
    groundRay = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0), 0, 24);
    groundHit = new THREE.Vector3();
    scene.updateMatrixWorld(true);
    world.traverse(function (o) {
      if (!o.isMesh) return;
      var grid = kerbGrid;
      var building = o.userData.kind !== 'sidewalk' && buildingOf(o, world);
      if (o.userData.kind !== 'sidewalk' && !building) {
        /* Hill ridges: skip the LOD bands the camera is not showing
           (every band carries the same geometry). They index into their
           own grid so the shadow can tell hill ground from road/kerb. */
        var ridge = false;
        for (var p = o.parent; p && p !== world; p = p.parent) {
          if (p.visible === false) return;
          if (p.name === 'hill-ridge') { ridge = true; break; }
        }
        if (!ridge) return;
        grid = ridgeGrid;
      }
      /* The park ramps are separate, rotated meshes. Keep their local
         ray tests so rounding at the slope edges stays identical. */
      if (o.userData.subkind === 'curbRamp') {
        kerbRamps.push(o);
        return;
      }
      var pos = o.geometry.attributes.position, index = o.geometry.index;
      var vertices = [];
      for (var i = 0; i < pos.count; i++) {
        vertices.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld));
      }
      /* The render batch spans the city. Index just the upward faces
         a downward ray can hit, including the rounded kerb corners. */
      var count = index ? index.count : pos.count;
      for (var j = 0; j < count; j += 3) {
        var a = vertices[index ? index.getX(j) : j];
        var b = vertices[index ? index.getX(j + 1) : j + 1];
        var c = vertices[index ? index.getX(j + 2) : j + 2];
        if ((b.z - a.z) * (c.x - a.x) <= (b.x - a.x) * (c.z - a.z)) continue;
        if (building && (Math.max(a.y, b.y, c.y) > STEP_MAX ||
            Math.max(a.y, b.y, c.y) - Math.min(a.y, b.y, c.y) > 0.01)) continue;
        var minX = Math.floor(Math.min(a.x, b.x, c.x) / KERB_CELL);
        var maxX = Math.floor(Math.max(a.x, b.x, c.x) / KERB_CELL);
        var minZ = Math.floor(Math.min(a.z, b.z, c.z) / KERB_CELL);
        var maxZ = Math.floor(Math.max(a.z, b.z, c.z) / KERB_CELL);
        for (var x = minX; x <= maxX; x++) {
          var column = grid[x] || (grid[x] = {});
          for (var z = minZ; z <= maxZ; z++) {
            if (!column[z]) column[z] = [];
            column[z].push(a, b, c);
          }
        }
      }
    });
  }

  /* Same downward triangle test as the mesh raycast. Keep the highest
     hit where strips overlap, without allocating a hit list per wheel. */
  function groundHeight(x, z) {
    var pool = RC.gardenPools ? RC.gardenPools.floorAt(x, z) : null;
    if (pool !== null) {
      groundRidge = false;
      return pool;
    }
    if (!kerbGrid) buildKerbGrid();
    /* the shaped road surface is the base height: crests and camber
       from the shared profile, so wheels never sink under a crest and
       the collision surface matches the drawn mesh */
    var height = (RC.roadProfile && RC.roadProfile.ready) ?
      RC.roadProfile.heightAt(x, z) : 0;
    if (!kerbGrid) return height;
    groundRay.ray.origin.set(x, 20, z);
    rampHits.length = 0;
    groundRay.intersectObjects(kerbRamps, false, rampHits);
    if (rampHits.length && rampHits[0].point.y > height) height = rampHits[0].point.y;
    groundRidge = false;
    var column = kerbGrid[Math.floor(x / KERB_CELL)];
    var faces = column && column[Math.floor(z / KERB_CELL)];
    if (faces) {
      for (var i = 0; i < faces.length; i += 3) {
        if (groundRay.ray.intersectTriangle(faces[i], faces[i + 1], faces[i + 2], true, groundHit)) {
          height = Math.max(height, groundHit.y);
        }
      }
    }
    var floor = RC.vehicleBreach && RC.vehicleBreach.floorAt(x, z);
    /* null where nothing is broken into: a dip lies below that "0" */
    if (floor !== null && floor !== undefined && floor > height) height = floor;
    /* hill ridges live in their own grid so the shadow can tell them
       from road and kerb (which keep the flat shadow) */
    var rcolumn = ridgeGrid && ridgeGrid[Math.floor(x / KERB_CELL)];
    var rfaces = rcolumn && rcolumn[Math.floor(z / KERB_CELL)];
    if (rfaces) {
      for (var k = 0; k < rfaces.length; k += 3) {
        if (groundRay.ray.intersectTriangle(rfaces[k], rfaces[k + 1], rfaces[k + 2], true, groundHit)) {
          if (groundHit.y > height) { height = groundHit.y; groundRidge = true; }
        }
      }
    }
    /* the high country round the map stands on the same lines and roll as
       its mesh (js/models/backdrop.js rangeHeight), so a foot, a wheel or
       a low flight meets the slope that is drawn instead of passing
       through it; inside its first row it is the flat ground */
    var outer = RC.models && RC.models.backdrop && RC.models.backdrop.rangeHeight ?
      RC.models.backdrop.rangeHeight(x, z) : 0;
    if (outer > height) { height = outer; groundRidge = true; }
    /* the outer country beyond the range stands on the same rows and roll
       as its mesh (js/models/backdrop.js countryHeight), so a foot out
       there meets the ground that is drawn */
    var country = RC.models && RC.models.backdrop && RC.models.backdrop.countryHeight ?
      RC.models.backdrop.countryHeight(x, z) : 0;
    if (country > height) { height = country; groundRidge = true; }
    /* fallen roofs and floors are ground too */
    var debris = RC.buildingDamage && RC.buildingDamage.surface(x, z);
    if (debris !== null && debris !== undefined && debris > height) {
      height = debris;
      groundRidge = true;       /* the shadow lies on the slope */
    }
    return height;
  }

  /* Per-wheel rest data in car-local space (x right, z back), captured
     once at init: the ground is sampled under each wheel and the body
     leans on the plane through the samples. Falls back to four fixed
     offsets when the model exposes no wheel pivots (body lean only). */
  function captureWheelRest() {
    wheelRest = [];
    if (!exterior) return;
    exterior.updateMatrixWorld(true);
    var wp = new THREE.Vector3();
    for (var i = 0; i < wheels.length; i++) {
      wheels[i].getWorldPosition(wp);
      var lp = exterior.worldToLocal(wp.clone());
      wheelRest.push({
        x: lp.x, z: lp.z, node: wheels[i],
        restY: wheels[i].position.y,
        r: wheels[i].userData.radius || 0.33
      });
    }
    if (!wheelRest.length) {
      var pts = [[-WHEEL_TRACK, -CAR_AXLE], [WHEEL_TRACK, -CAR_AXLE],
                 [-WHEEL_TRACK, CAR_AXLE], [WHEEL_TRACK, CAR_AXLE]];
      for (var k = 0; k < pts.length; k++) {
        wheelRest.push({ x: pts[k][0], z: pts[k][1], node: null, restY: 0, r: 0 });
      }
    }
    contactShadow = exterior.getObjectByName('contact-shadow') || null;
    wheelH = wheelRest.map(function () { return 0; });
    wheelRidge = wheelRest.map(function () { return false; });
  }

  /* Ground height under each wheel at the current pose. Car-local
     (x right, z back) maps to world through the heading: right is
     (cos h, -sin h), back is (sin h, cos h). */
  function sampleGround() {
    var sinH = Math.sin(state.heading), cosH = Math.cos(state.heading);
    for (var i = 0; i < wheelRest.length; i++) {
      var w = wheelRest[i];
      wheelH[i] = groundHeight(
        state.pos.x + w.x * cosH + w.z * sinH,
        state.pos.z - w.x * sinH + w.z * cosH);
      wheelRidge[i] = groundRidge;
    }
  }

  /* Ride at the ground below: the body takes the plane through the
     wheel samples — mean height, roll from the left/right averages,
     pitch from the front/back averages — smoothed so a kerb climb
     reads as suspension travel. Each wheel then keeps the residual
     between its own ground height and that plane as a local offset,
     so no wheel ever floats or sinks, even mid-climb or with one
     wheel on the kerb. The contact shadow stays flat on the ground
     at the plane height. snap=true jumps straight to the targets. */
  function applyTerrain(dt, snap, hitF, hitR) {
    if (!wheelRest.length) return;
    sampleGround();
    var sum = 0, hL = 0, hR = 0, hF = 0, hB = 0;
    var nL = 0, nR = 0, nF = 0, nB = 0;
    var minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (var i = 0; i < wheelRest.length; i++) {
      var w = wheelRest[i], h = wheelH[i];
      sum += h;
      if (w.x < 0) { hL += h; nL++; } else { hR += h; nR++; }
      if (w.z < 0) { hF += h; nF++; } else { hB += h; nB++; }
      if (w.x < minX) minX = w.x;
      if (w.x > maxX) maxX = w.x;
      if (w.z < minZ) minZ = w.z;
      if (w.z > maxZ) maxZ = w.z;
    }
    var targetY = sum / wheelRest.length;
    var targetRoll = Math.atan2(hR / (nR || 1) - hL / (nL || 1), maxX - minX || 1);
    var targetPitch = Math.atan2(hF / (nF || 1) - hB / (nB || 1), maxZ - minZ || 1);
    /* stiffer springs pass a kerb on to the body sooner */
    var tune = chassisTune;
    var k = snap ? 1 : Math.min(1, dt * GROUND_LERP * (tune ? tune.spring : 1));
    state.pos.y += (targetY - state.pos.y) * k;
    terrainRoll += (targetRoll - terrainRoll) * k;
    terrainPitch += (targetPitch - terrainPitch) * k;
    var hurt = tyreCar && RC.models.wheelDamage.effects(tyreCar);
    /* ride height: the body and its tilt move, the wheels stay down */
    var heave = (hurt ? hurt.heave : 0) - (tune ? (tune.front + tune.rear) / 2 : 0);
    var rake = tune ? Math.atan((tune.front - tune.rear) / (maxZ - minZ || 1)) : 0;
    for (var j = 0; j < wheelRest.length; j++) {
      var hw = hurt && hurt.lost && tyreCar.userData.wheelDamage.wheels[j];
      wheelRest[j].ground = wheelH[j] - state.pos.y + heave -
        (hw && hw.node === wheelRest[j].node ? RC.models.wheelDamage.sink(hw) : 0);
    }
    RC.bodyAttitude.update(dt, snap, state, latVel, bodyTilt, wheelRest,
      terrainPitch + rake + (hurt ? hurt.pitch : 0), terrainRoll + (hurt ? hurt.roll : 0),
      tuning.bodyRoll, hitF, hitR, tune);
    [bodyTilt, chassis, interior].forEach(function (part) {
      if (part) RC.models.wheelDamage.lower(part, heave);
    });
    if (chassis) chassis.quaternion.copy(bodyTilt.quaternion);
    if (interior) interior.quaternion.copy(bodyTilt.quaternion);
    if (contactShadow && exterior) {
      contactShadow.position.y = targetY - state.pos.y + 0.04;
      /* on a hill the shadow lies on the slope; road and kerb keep the
         flat shadow (wheelRidge says which ground won under each wheel) */
      shadowOnHill = false;
      for (var s = 0; s < wheelRidge.length; s++) if (wheelRidge[s]) shadowOnHill = true;
      if (shadowOnHill) contactShadow.position.y += 0.06; // clear ridges between wheel samples
      shadowGround = contactShadow.position.y;
      updateShadow();
    }
  }

  /* Keep the contact shadow on the ground and aligned with the
     heading: its wanted world orientation countered through the
     parent chain, so body lean never tilts or lifts it. On hill
     ground it also takes the terrain plane's tilt, so the slope does
     not cut it in a hard line; road and kerb keep it flat. */
  function updateShadow() {
    if (!contactShadow || !exterior) return;
    if (!shadowQ) {
      shadowQ = new THREE.Quaternion();
      shadowQParent = new THREE.Quaternion();
      shadowQWant = new THREE.Quaternion();
      shadowE = new THREE.Euler();
    }
    shadowE.set(0, state.heading, 0);
    shadowQWant.setFromEuler(shadowE);
    if (shadowOnHill) {
      /* terrain plane normal in car-local space is (-roll, 1, pitch) */
      shadowE.set(terrainPitch, 0, terrainRoll);
      shadowQ.setFromEuler(shadowE);
      shadowQWant.multiply(shadowQ);
    }
    shadowE.set(-Math.PI / 2, 0, 0);
    shadowQ.setFromEuler(shadowE);
    shadowQWant.multiply(shadowQ);
    exterior.getWorldQuaternion(shadowQParent);
    contactShadow.quaternion.copy(shadowQParent.invert()).multiply(shadowQWant);
  }

  /* Is this object still inside the world group? Taken parked cars are
     attached out of it (player.js enter) and round restore attaches them
     back at their own parking spot (player.js restoreTaken), so group
     membership - not the once-collected list - says whether a static
     obstacle exists right now. */
  function inWorld(o) {
    var p = o;
    while (p) {
      if (p.name === 'world') return true;
      p = p.parent;
    }
    return false;
  }

  /* A porch post or railing that is no longer there. */
  function missingRail(o) {
    var damage = RC.buildingDamage;
    if (!o.porch || !damage) return false;
    if (RC.models.canopyParts && RC.models.canopyParts.owns(o.porch)) {
      return RC.models.canopyParts.gone(o.porch, o.post);
    }
    return damage.fallenAt(o.porch, o.x, o.z) ||
      o.post !== undefined && !!RC.structuralParts && RC.structuralParts.gone(o.porch, o.post) ||
      o.rail !== undefined && damage.railingGone(o.porch, o.rail);
  }

  /* A building breached or partly down is what still stands and its rubble. */
  function ruinSolids(o) {
    var damage = RC.buildingDamage, level = !!(o.obj && o.obj.parent && o.obj.parent.isLOD);
    var body = level ? o.obj.parent : o.obj;
    /* the garage is stopped by its walls: one goes with the bay it stands in */
    if (o.obj && o.obj.name === 'garage-wall') {
      var garage = o.obj.parent.parent;
      return damage && damage.fallen(garage) && damage.fallenAt(garage, o.x, o.z) ? [] : null;
    }
    var stamp = body && body.userData.damageStamp;
    if (!damage || !stamp) return null;
    if (level) return [];      /* the drawn levels share the building's own box */
    if (o.ruinStamp !== stamp) {
      o.ruinStamp = stamp;
      /* null while every ground wall stands: the whole box still stops the car */
      var stands = damage.footprint(o.obj);
      /* a shell a car can break answers for itself until it falls */
      if (stands && !damage.fallen(body) && RC.vehicleBreach && RC.vehicleBreach.solids(o)) {
        o.ruin = null;
        return null;
      }
      o.ruin = stands && stands.map(function (b) {
        var at = o.obj.localToWorld(new THREE.Vector3(b.x, 0, b.z));
        return { x: at.x, z: at.z, cos: o.cos, sin: o.sin, hx: b.hx, hz: b.hz,
          bound: Math.hypot(b.hx, b.hz) + CAR_AXLE + CAR_RADIUS + 1, obj: o.obj };
      });
    }
    return o.ruin;
  }

  /* Circle vs one oriented footprint: the deepest penetration of the
     collision circle at (cxp, czp) into o {x, z, cos, sin, hx, hz,
     bound}, or null when clear. The normal comes back in world space,
     out of the obstacle toward the car. Shared by the static
     footprints and the per-frame traffic footprints. */
  function circleHit(cxp, czp, o) {
    var dx = cxp - o.x, dz = czp - o.z;
    if (dx * dx + dz * dz > o.bound * o.bound) return null;
    /* only near hits pay the parent walk; dead entries (mesh taken out
       of the world group) never push */
    if (missingRail(o) || (o.obj && !inWorld(o.obj))) return null;
    /* into the obstacle's local frame */
    var lx = dx * o.cos - dz * o.sin;
    var lz = dx * o.sin + dz * o.cos;
    var qx = clamp(lx, -o.hx, o.hx);
    var qz = clamp(lz, -o.hz, o.hz);
    var ddx = lx - qx, ddz = lz - qz;
    var d2 = ddx * ddx + ddz * ddz;
    if (d2 >= CAR_RADIUS * CAR_RADIUS) return null;
    var nlx, nlz, pen;
    if (d2 > 1e-6) {
      var d = Math.sqrt(d2);
      nlx = ddx / d; nlz = ddz / d; pen = CAR_RADIUS - d;
    } else {
      /* center inside the footprint: least-penetration axis */
      var ox = o.hx - Math.abs(lx), oz = o.hz - Math.abs(lz);
      if (ox < oz) { nlx = lx >= 0 ? 1 : -1; nlz = 0; pen = ox + CAR_RADIUS; }
      else { nlx = 0; nlz = lz >= 0 ? 1 : -1; pen = oz + CAR_RADIUS; }
    }
    /* normal back to world (out of the wall, toward the car) */
    return {
      pen: pen,
      nx: nlx * o.cos + nlz * o.sin,
      nz: -nlx * o.sin + nlz * o.cos
    };
  }

  /* Police deploy cruisers directly in the scene, outside both the
     static world and moving traffic. Refresh once per frame so a lifted
     block or a cruiser handed to the driver leaves no invisible wall. */
  var blockade = [];
  function collectBlockade() {
    blockade.length = 0;
    var children = root.parent && root.parent.children;
    var driven = drivenRoot();
    var fleet = RC.traffic && RC.traffic.vehicles;
    for (var i = 0; children && i < children.length; i++) {
      var mesh = children[i];
      if (!mesh.userData || !mesh.userData.roadblock || !mesh.visible || mesh === driven) continue;
      if (fleet && fleet.some(function (v) { return v.mesh === mesh; })) continue;
      blockade.push(mesh);
    }
  }

  /* Traffic lights are one instanced mesh. World.js refills it for each
     picture, always with every post within 60 m of the camera, so the
     posts near the car are read from it as they stand. */
  /* m: what can stand in for an obstacle, such as all walls of the building
     it is part of, reaches no farther from it */
  var REPLACED_WITHIN = 80;
  function nearbySolids(reach, x0, z0, withParked, keep) {
    var list = [];
    if (x0 === undefined) { x0 = state.pos.x; z0 = state.pos.z; }
    function add(o) {
      var dx = x0 - o.x, dz = z0 - o.z;
      if (Math.abs(dx * o.cos - dz * o.sin) > reach + o.hx ||
          Math.abs(dx * o.sin + dz * o.cos) > reach + o.hz) return;
      if (missingRail(o) || (o.obj && !inWorld(o.obj))) return;
      if (o.door && o.door.gone && o.door.gone()) return;   /* an open door */
      o.heading = Math.atan2(o.sin, o.cos);
      o.vx = o.vz = o.yawRate = o.invMass = o.invInertia = 0;
      list.push(o);
    }
    obstacles.forEach(function (o) {
      var far = reach + o.hx + o.hz + REPLACED_WITHIN;
      if (Math.abs(x0 - o.x) > far || Math.abs(z0 - o.z) > far) return;
      if (keep && !keep(o)) return;      /* before a ruin's boxes are worked out */
      if (withParked || !o.obj || o.obj.userData.wheels === undefined) {
        var ruin = ruinSolids(o) || RC.vehicleBreach && RC.vehicleBreach.solids(o);
        if (ruin) ruin.forEach(add);
        else add(o);
      }
    });
    if (RC.aircraftHulls) RC.aircraftHulls.meshes.forEach(function (mesh) {
      /* a flown helicopter gives way: js/aircraft-contact.js */
      if (RC.aircraftContact && RC.aircraftContact.live(mesh)) return;
      if (!mesh.parent || !mesh.visible || Math.abs(mesh.position.x - x0) > reach + 9 ||
          Math.abs(mesh.position.z - z0) > reach + 9) return;
      var ground = groundHeight(x0, z0);
      var driven = drivenRoot(), size = driven && driven.userData.size;
      var roof = ground + (size && size.height || 1.65);
      RC.aircraftHulls.volumes(mesh).forEach(function (b) {
        if (!withParked && (b.minY >= roof || b.maxY <= ground)) return;
        add({ x: b.x, z: b.z, cos: b.cos, sin: b.sin, hx: b.hx, hz: b.hz,
          minY: b.minY, maxY: b.maxY, aircraft: mesh, key: b });
      });
    });
    /* fallen slabs too high to drive over, wherever they came down */
    if (RC.structuralDebris) RC.structuralDebris.near(x0, z0, reach).forEach(function (q) {
      add({ x: (q.x0 + q.x1) / 2, z: (q.z0 + q.z1) / 2, cos: 1, sin: 0,
        hx: (q.x1 - q.x0) / 2, hz: (q.z1 - q.z0) / 2, key: q });
    });
    if (RC.interiorColumns) RC.interiorColumns.solids(x0, z0, add);
    if (signalPosts) {
      var at = signalPosts.instanceMatrix.array;
      for (var i = 0; i < signalPosts.count; i++) {
        var x = at[i * 16 + 12], z = at[i * 16 + 14];
        if (at[i * 16 + 5] < 0.99) continue;          /* knocked over */
        if (Math.abs(x - x0) > reach + POLE_HALF ||
            Math.abs(z - z0) > reach + POLE_HALF) continue;
        add({ x: x, z: z, cos: 1, sin: 0, hx: POLE_HALF, hz: POLE_HALF, key: x + ',' + z });
      }
    }
    return list;
  }

  /* Read-only: footprints { x, z, cos, sin, hx, hz } of all that stands
     fixed within reach of a point, parked cars and the mission ambulance
     included. */
  function solidsNear(x, z, reach, keep) {
    if (!obstacles) buildObstacles();
    var list = obstacles ? nearbySolids(reach, x, z, true, keep) : [];
    dynamicStatics.forEach(function (d) {
      var at = d.mesh.position;
      if (Math.hypot(at.x - x, at.z - z) >= reach + 5) return;
      var size = (d.mesh.userData && d.mesh.userData.size) || { x: 1.9, z: 4.4 }, rot = d.mesh.rotation.y;
      list.push({ x: at.x, z: at.z, cos: Math.cos(rot), sin: Math.sin(rot), hx: size.x / 2, hz: size.z / 2 });
    });
    return list;
  }

  /* ---- vehicles in a crash ---- */

  /* Traffic, burnt wrecks, block cars, cars the player left, parked cars
     and the mission ambulance all crash by the same rules. Those that
     traffic.js does not drive get a record here: { mesh, x, z, fx, fz,
     speed, loose } and, while they slide, skid like the others. */
  var records = new WeakMap();
  var roster = [];
  function record(mesh, x, z, heading) {
    var r = records.get(mesh);
    if (!r) records.set(mesh, r = { mesh: mesh, loose: true, wreck: true, speed: 0 });
    r.x = x;
    r.z = z;
    r.fx = -Math.sin(heading);
    r.fz = -Math.cos(heading);
    if (!r.skid) r.speed = 0;
    r.parked = r.own = false;
    r.shape = r.block = null;
    return r;
  }

  function atMesh(mesh) { return record(mesh, mesh.position.x, mesh.position.z, mesh.rotation.y); }

  /* Everybody who can be hit, once per frame. */
  function collectRoster(dt) {
    roster.length = 0;
    var driving = isDriving(), driven = drivenRoot(), i, r;
    ((RC.traffic && RC.traffic.vehicles) || []).forEach(function (v) {
      if (v && !v.dead && v.mesh && !(driving && v.mesh === driven)) roster.push(v);
    });
    ((RC.traffic && RC.traffic.wrecks) || []).forEach(function (v) {
      if (v && v.mesh && !(driving && v.mesh === driven)) roster.push(v);
    });
    collectBlockade();
    var blocks = (RC.police && RC.police.roadblocks) || [];
    blockade.forEach(function (mesh) {
      r = atMesh(mesh);
      r.block = blocks.find(function (b) { return b.mesh === mesh; }) || null;
      roster.push(r);
    });
    var left = null;
    ((RC.player && RC.player.props) || []).forEach(function (p) {
      if (!p || !p.mesh) return;
      r = atMesh(p.mesh);
      /* on foot, state.pos rests in the car he just left */
      if (!driving && !p.moved && Math.hypot(r.x - state.pos.x, r.z - state.pos.z) < 0.3) left = r;
      roster.push(r);
    });
    if (!driving && root && root.visible && !left) {
      left = record(root, state.pos.x, state.pos.z, state.heading);
      if (sedanSize) left.shape = { name: 'sedan', userData: { size: sedanSize } };
      roster.push(left);
    }
    if (left) left.own = true;
    dynamicStatics.forEach(function (d) {
      /* missions.js drives it: its speed is what it moved */
      var from = d.x === undefined ? d.mesh.position : d;
      r = atMesh(d.mesh);
      if (!r.skid) {
        var moved = (r.x - from.x) * r.fx + (r.z - from.z) * r.fz;
        r.speed = moved > 0 && moved < 60 * dt ? moved / dt : 0;
      }
      d.x = r.x;
      d.z = r.z;
      roster.push(r);
    });
    for (i = 0; i < parked.length; i++) {
      var o = parked[i];
      if (!inWorld(o.obj)) continue;
      r = record(o.obj, o.x, o.z, Math.atan2(o.sin, o.cos));
      r.parked = true;
      roster.push(r);
    }
  }

  /* the outline collisions take of the car he drives */
  function shapeOf(mesh) {
    return mesh === root && sedanSize ?
      { name: 'sedan', userData: { size: sedanSize, addedKg: root.userData.addedKg } } : mesh;
  }

  /* ---- for js/aircraft-contact.js ---- */

  function contactVehicle(mesh, x, z, heading, vx, vz, yawRate) {
    var size = mesh.userData && mesh.userData.size || (mesh === root && sedanSize) ||
      { x: 1.9, z: 4.4, height: 1.5 };
    return { mesh: mesh, x: x, y: groundHeight(x, z), z: z, heading: heading, vx: vx, vz: vz,
      yawRate: yawRate || 0, hx: size.x / 2, hz: size.z / 2, height: size.height || 1.5,
      mass: RC.vehicleImpact.massOf(mesh === root ? { name: 'sedan', userData: { size: size } } : mesh) +
        (mesh.userData && mesh.userData.addedKg || 0) };
  }

  /* everybody who can be touched now, the car he drives first */
  function contactVehicles() {
    var list = [];
    if (isDriving()) {
      var sin = Math.sin(state.heading), cos = Math.cos(state.heading);
      var me = contactVehicle(drivenRoot(), state.pos.x, state.pos.z, state.heading,
        -sin * state.speed + cos * latVel, -cos * state.speed - sin * latVel, turning);
      me.own = true;
      list.push(me);
    }
    /* a friend's car on the move: also in the roster, as a standing one */
    var friends = RC.lanAircraftContact ? RC.lanAircraftContact.cars() : [];
    roster.forEach(function (v) {
      if (v.dead && !v.wreck) return;
      if (friends.some(function (c) { return c.mesh === v.mesh; })) return;
      var b = vehicleBody(v), one = contactVehicle(v.mesh, v.x, v.z, b.heading, b.vx, b.vz, b.yawRate);
      one.of = v;
      list.push(one);
    });
    friends.forEach(function (c) {
      list.push(contactVehicle(c.mesh, c.mesh.position.x, c.mesh.position.z, c.mesh.rotation.y,
        c.vx || 0, c.vz || 0));
    });
    return list;
  }

  /* a change of speed from outside: a hard one makes it skid, a gentle one
     only slows it or drags it aside */
  function contactPush(car, dvx, dvz) {
    car.vx += dvx;
    car.vz += dvz;
    if (car.own) {
      var sin = Math.sin(state.heading), cos = Math.cos(state.heading);
      state.speed += -sin * dvx - cos * dvz;
      latVel += cos * dvx - sin * dvz;
      return;
    }
    var v = car.of;
    if (!v) return;
    if (v.skid || v.loose || v.wreck || Math.hypot(dvx, dvz) > 0.5) {
      var b = vehicleBody(v);
      b.vx += dvx;
      b.vz += dvz;
      if (!holds(v, b, 1 / 60)) setSkid(v, b);
    } else {
      v.speed = Math.max(0, (v.speed || 0) + dvx * v.fx + dvz * v.fz);
    }
  }

  function isDriving() {
    var ps = RC.player && RC.player.state;
    /* one who is jumping out is at the wheel until he has left his seat */
    return !ps || ps.mode === 'driving' || ps.mode === 'bail' && !!ps.car;
  }

  function halfLength(mesh) {
    var size = mesh && mesh.userData && mesh.userData.size;
    return (size ? size.z : 4.4) / 2;
  }

  function headingOf(v) {
    return v.parked || v.own ? Math.atan2(-v.fx, -v.fz) : v.mesh.rotation.y;
  }

  function vehicleBody(v, fixed) {
    var fx = v.fx || 0, fz = v.fz || 0, m = v.skid;
    return RC.vehicleImpact.body(v.shape || v.mesh, v.x, v.z, headingOf(v),
      m ? m.vx : fx * (v.speed || 0), m ? m.vz : fz * (v.speed || 0), m ? m.yawRate : 0, fixed);
  }

  /* How deep a vehicle stands in walls, posts or other vehicles: a
     crash may not shove it any deeper. */
  function crowding(v) {
    var me = vehicleBody(v), deep = 0;
    var ahead = Math.max(0, me.hz - CAR_RADIUS);
    for (var c = -1; c <= 1; c++) {
      var x = v.x - Math.sin(me.heading) * ahead * c;
      var z = v.z - Math.cos(me.heading) * ahead * c;
      for (var i = 0; obstacles && i < obstacles.length; i++) {
        if (obstacles[i].obj === v.mesh) continue;
        var hit = circleHit(x, z, obstacles[i]);
        if (hit && hit.pen > deep) deep = hit.pen;
      }
    }
    for (var j = 0; j < roster.length; j++) {
      var o = roster[j];
      if (o === v || o.parked || (o.dead && !o.wreck) ||
          Math.abs(o.x - v.x) + Math.abs(o.z - v.z) > 16) continue;
      var near = RC.vehicleImpact.contact(me, vehicleBody(o));
      if (near && near.pen > deep) deep = near.pen;
    }
    return deep;
  }

  /* Move a vehicle by (dx, dz) and turn it, in the terms its own driving
     uses: a cruiser off the road graph has a free place, others in traffic a
     distance along the lane or the corner and an offset to the right. */
  function moveVehicle(v, dx, dz, turn) {
    v.x += dx;
    v.z += dz;
    if (RC.trafficSteering) RC.trafficSteering.shift(v, dx, dz, turn);
    if (v.loose || v.wreck) {
      if (v.own) {
        state.pos.x = v.x;
        state.pos.z = v.z;
        state.heading += turn;
      }
      var h = headingOf(v) + turn;
      v.fx = -Math.sin(h);
      v.fz = -Math.cos(h);
      v.mesh.rotation.y = h;
      if (v.block) { v.block.x = v.x; v.block.z = v.z; v.block.hit = true; }
    } else {
      v.knockYaw = (v.knockYaw || 0) + turn;
      v.mesh.rotation.y += turn;
      if (!v.directPursuit) {
        var along = dx * v.fx + dz * v.fz;
        v.swerve = (v.swerve || 0) + dz * v.fx - dx * v.fz;
        if (v.turn) {
          v.turn.u = Math.max(0, v.turn.u + along / v.turn.len);
          v.turn.sideHit = true;      /* the corner keeps the whole offset */
        } else {
          v.progress += along;
          if (v.progress < 0) { v.progress = 0; v.strayed = true; }   /* pushed back over a junction */
        }
      }
    }
    v.mesh.position.x = v.x;
    v.mesh.position.z = v.z;
  }

  /* The same, but only where nothing stands in the way: false, and
     nothing moved, when something does. */
  function shoveVehicle(v, dx, dz, turn) {
    var old = [v.progress, v.swerve, v.turn && v.turn.u];
    var before = crowding(v);
    moveVehicle(v, dx, dz, turn);
    if (crowding(v) <= before + 0.01) return true;
    moveVehicle(v, -dx, -dz, -turn);
    v.progress = old[0];
    v.swerve = old[1];
    if (v.turn) v.turn.u = old[2];
    return false;
  }

  /* A tank among the cars nobody drives: push(x, z, mesh) says how far one
     of them is moved. True when one cannot be. */
  function shoveStanding(push) {
    var stuck = false;
    roster.forEach(function (r) {
      if (records.get(r.mesh) !== r || r.block || !r.mesh.parent ||
          dynamicStatics.some(function (d) { return d.mesh === r.mesh; }) ||
          (RC.traffic.wrecks || []).some(function (w) { return w.mesh === r.mesh; })) return;
      var by = push(r.x, r.z, r.mesh);
      if (!by) return;
      if (r.parked && !(RC.player && RC.player.loosen(r.mesh))) { stuck = true; return; }
      r.parked = false;
      if (!shoveVehicle(r, by.x, by.z, 0)) stuck = true;
      else r.mesh.position.y = groundHeight(r.x, r.z);
    });
    return stuck;
  }

  /* A hit gave a vehicle the motion of body b: it slides on by that. */
  function setSkid(v, b) {
    v.skid = { vx: b.vx, vz: b.vz, yawRate: b.yawRate };
    v.speed = Math.max(0, b.vx * v.fx + b.vz * v.fz);
    if (skidding.indexOf(v) < 0) skidding.push(v);
  }

  /* Brakes and tyres hold a standing car against a push that would move it
     less than they take off within the frame. One parked in the world
     comes loose here, unless it is not to be moved (the dealer's stock). */
  function holds(v, b, dt) {
    if (!v.loose && !v.wreck || v.skid || v.speed) return false;
    if (Math.hypot(b.vx, b.vz) < STAND_GRIP * dt && Math.abs(b.yawRate) < STAND_GRIP * dt) return true;
    if (!v.parked) return false;
    if (!RC.player || !RC.player.loosen(v.mesh)) return true;
    v.parked = false;
    return false;
  }

  /* The side they met on is the one reached last. Slow or already deep in
     each other that can be a far one: then it is the shallowest. */
  function touch(a, b, dt) {
    var hit = RC.vehicleImpact.contact(a, b);
    if (!hit || hit.pen <= 0.2 + 1.5 * dt * Math.hypot(a.vx - b.vx, a.vz - b.vz)) return hit;
    var still = Object.assign({}, a, { vx: b.vx, vz: b.vz });
    return RC.vehicleImpact.contact(still, b);
  }

  /* Two bodies meet. Changes their speeds, or a's alone when b's brakes
     hold it. Returns what RC.vehicleImpact.collide does, with held set. */
  function meet(a, b, v, hit, dt) {
    var was = [a.vx, a.vz, a.yawRate];
    var crash = RC.vehicleImpact.collide(a, b, hit);
    if (!crash || !holds(v, b, dt)) return crash;
    a.vx = was[0]; a.vz = was[1]; a.yawRate = was[2];
    crash = RC.vehicleImpact.collide(a, vehicleBody(v, true), hit);
    if (crash) crash.held = true;
    return crash;
  }

  /* Damage of a crash that the player's car has no part in. */
  function crashApart(v, its, hit, sign, other) {
    var now = performance.now() / 1000;
    if (now - (v.crashAt || -1) < CRASH_GAP) return;
    v.crashAt = now;
    crashDamage(v.mesh, its);
    var far = Math.hypot(v.x - state.pos.x, v.z - state.pos.z);
    if (its < DENT_IMPACT || far > CRASH_SEEN) return;
    var nx = hit.nx * sign, nz = hit.nz * sign;
    var tail = -(nx * v.fx + nz * v.fz) >= Math.SQRT1_2;
    crashVisuals(0, nx, nz, hit.pen, hit.x + nx * CAR_RADIUS, hit.z + nz * CAR_RADIUS,
      v, null, tail ? its : null, its);
    if (other && RC.audio && RC.audio.crash) {
      RC.audio.crash(clamp(its / CRASH_FULL_IMPACT, 0.12, 1) / (1 + far / 15));
    }
  }

  /* One vehicle in motion against another: each pair once per step. */
  function meetEachOther(a, b, dt) {
    var dx = a.x - b.x, dz = a.z - b.z;
    if (dx * dx + dz * dz > 144) return;
    var one = vehicleBody(a), two = vehicleBody(b);
    var hit = touch(one, two, dt);
    if (!hit) return;
    /* the car the player left stands on its brakes when one rolls up to it */
    var gentle = -((one.vx - two.vx) * hit.nx + (one.vz - two.vz) * hit.nz) <= CRASH_MIN_IMPACT;
    var stands = a.own && !a.skid && gentle;
    if (stands) one = vehicleBody(a, true);
    var crash = stands ? RC.vehicleImpact.collide(one, two, hit) : meet(one, two, b, hit, dt);
    var fixed = b.parked || (crash && crash.held) || (b.own && !b.skid && gentle);
    var share = stands ? 0 : fixed ? 1 : one.invMass / (one.invMass + two.invMass);
    if (share) moveVehicle(a, hit.nx * hit.pen * share, hit.nz * hit.pen * share, 0);
    if (share < 1) moveVehicle(b, -hit.nx * hit.pen * (1 - share), -hit.nz * hit.pen * (1 - share), 0);
    if (!crash) return;
    if (a.skid || crash.closing > CRASH_MIN_IMPACT && !stands) setSkid(a, one);
    if (!fixed) {
      if (b.skid || b.loose || b.wreck || crash.closing > CRASH_MIN_IMPACT) setSkid(b, two);
      else b.speed = Math.max(0, two.vx * b.fx + two.vz * b.fz);
    }
    if (crash.closing <= CRASH_MIN_IMPACT) return;
    crashApart(a, crash.dvA * 2, hit, -1, false);
    crashApart(b, crash.dvB * 2, hit, 1, true);
  }

  /* A pursuit driver can follow a lane, cut across it or back out.
     Sweep the actual change of pose, including the outside corners of
     a turn, before handing a contact to the ordinary crash solver. */
  function sweepCruiser(v, x, z, heading, dt, extraX, extraZ) {
    if (v.dead || v.skid || !obstacles || !(dt > 0)) return;
    if (extraX || extraZ) moveVehicle(v, extraX, extraZ, 0);
    var dx = v.x - x, dz = v.z - z, travel = Math.hypot(dx, dz);
    var yaw = v.mesh.rotation.y - heading;
    yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    if (!travel && !yaw) return;
    var me = vehicleBody(v), radius = Math.hypot(me.hx, me.hz);
    var steps = Math.ceil((travel + radius * Math.abs(yaw)) / SLIDE_STEP);
    var solids = nearbySolids(radius + travel, x, z), cars = [];
    for (var i = 0; i < roster.length; i++) {
      var o = roster[i];
      if (o !== v && (!o.dead || o.wreck) && Math.abs(o.x - x) < travel + 12 &&
          Math.abs(o.z - z) < travel + 12) cars.push({ car: o, body: vehicleBody(o) });
    }
    /* Lane recovery can correct sideways position. Do not turn a
       correction into an unbounded impact speed. */
    var scale = 1 / Math.max(dt, travel / 55);
    me.vx = dx * scale;
    me.vz = dz * scale;
    me.yawRate = clamp(yaw / dt, -3, 3);
    for (var n = 1; n <= steps; n++) {
      var t = n / steps;
      me.x = x + dx * t;
      me.z = z + dz * t;
      me.heading = heading + yaw * t;
      var wall = false, other = null;
      for (i = 0; i < solids.length; i++) {
        if (solids[i].obj !== v.mesh && fixedHit(me, solids[i])) { wall = true; break; }
      }
      if (!wall) {
        for (i = 0; i < cars.length; i++) {
          if (touch(me, cars[i].body, dt / steps)) { other = cars[i].car; break; }
        }
      }
      if (!wall && !other) continue;
      moveVehicle(v, me.x - v.x, me.z - v.z, yaw * (t - 1));
      setSkid(v, me);
      if (other) meetEachOther(v, other, dt / steps);
      meetWalls(v, solids);
      v.pass = v.pursuitDrive = v.move = v.turnPlan = null;
      v.passCap = null;
      v.planT = v.turnPlanT = 0;
      v.pursuitReal = v.speed;
      return;
    }
  }

  /* The deepest overlap with what stands fixed, and the shift that answers
     it: clear of it, or, where another solid presses back, the mean of all
     the pushes, which settles where they balance. Clear of one and into
     another, turn about, would shake a wedged car from side to side: so a
     push back against the `last` one also goes only half the way. */
  function deepestFixed(me, solids, last) {
    var hits = [], best = null;
    for (var i = 0; i < solids.length; i++) {
      var hit = fixedHit(me, solids[i]);
      if (!hit) continue;
      hit.wall = solids[i];
      hits.push(hit);
      if (!best || hit.pen > best.pen) best = hit;
    }
    if (!best) return null;
    var wedged = hits.some(function (a) {
      return hits.some(function (b) { return a.nx * b.nx + a.nz * b.nz < 0; });
    });
    best.dx = best.nx * (best.pen + 0.001);
    best.dz = best.nz * (best.pen + 0.001);
    if (wedged) {
      best.dx = best.dz = 0;
      hits.forEach(function (h) {
        best.dx += h.nx * h.pen / hits.length;
        best.dz += h.nz * h.pen / hits.length;
      });
    } else if (last && best.nx * last.nx + best.nz * last.nz < 0) {
      best.dx /= 2;
      best.dz /= 2;
    }
    return best;
  }

  /* A sliding vehicle against what stands fixed: walls, posts, trunks. */
  function meetWalls(v, solids) {
    var best = null;
    for (var pass = 0; pass < 2; pass++) {
      var me = vehicleBody(v), m = { vx: me.vx, vz: me.vz };
      me.vx = me.vz = 0;
      best = deepestFixed(me, solids.filter(function (o) { return o.obj !== v.mesh; }), best);
      if (!best) return;
      var wall = best.wall;
      moveVehicle(v, best.dx, best.dz, 0);
      me.vx = m.vx;
      me.vz = m.vz;
      var crash = RC.vehicleImpact.collide(me, wall, best);
      if (!crash) continue;
      setSkid(v, me);
      if (crash.closing > CRASH_MIN_IMPACT) crashApart(v, crash.closing, best, -1, true);
    }
  }

  /* Something stands so near before a car just hit that its driver could
     no longer stop: until then it goes on by its momentum, on the brakes. */
  function runsInto(v) {
    var h = headingOf(v), fx = -Math.sin(h), fz = -Math.cos(h);
    var speed = v.skid.vx * fx + v.skid.vz * fz;
    if (speed < 0.5) return false;
    var reach = halfLength(v.mesh) + speed * speed / (2 * HIT_BRAKE) + 1;
    function inWay(x, z, half) {
      var dx = x - v.x, dz = z - v.z, on = dx * fx + dz * fz;
      return on > 0 && on < reach + half && Math.abs(dx * fz - dz * fx) < 2;
    }
    return (isDriving() && inWay(state.pos.x, state.pos.z, 2.3)) || roster.some(function (o) {
      return o !== v && (!o.dead || o.wreck) && inWay(o.x, o.z, halfLength(o.mesh));
    });
  }

  function brakeHard(v, dt) {
    var m = v.skid, speed = Math.hypot(m.vx, m.vz);
    var left = Math.max(0, 1 - HIT_BRAKE * dt / Math.max(speed, 0.01));
    m.vx *= left;
    m.vz *= left;
  }

  /* Once per frame, before traffic.js drives: the vehicles hit in a crash
     slide and turn on until their tyres have caught them, and pass on what
     they have to whatever they run into. Then the driver takes over at the
     speed that is left, from where the car came to stand. */
  function slideVehicles(dt) {
    roster.forEach(function (v) {
      if (v.strayed && !v.skid && !v.directPursuit) RC.traffic.recover(v);
      v.strayed = false;
    });
    skidding = skidding.filter(function (v) {
      if (v.skid && roster.indexOf(v) >= 0) return true;
      v.skid = null;
      return false;
    });
    var left = isDriving() ? null : roster.find(function (v) { return v.own; });
    if (!skidding.length && !left) return;
    var fastest = 0;
    skidding.forEach(function (v) {
      var m = v.skid;
      fastest = Math.max(fastest, Math.hypot(m.vx, m.vz) + Math.abs(m.yawRate) * halfLength(v.mesh));
    });
    var steps = clamp(Math.ceil(fastest * dt / SLIDE_STEP), 1, SLIDE_STEPS), sdt = dt / steps;
    var walls = new Map();
    for (var s = 0; s < steps; s++) {
      var movers = skidding.slice(), i, j;
      for (i = 0; i < movers.length; i++) {
        var m = movers[i].skid;
        moveVehicle(movers[i], m.vx * sdt, m.vz * sdt, m.yawRate * sdt);
      }
      if (left && !left.skid) movers.push(left);
      for (i = 0; i < movers.length; i++) {
        for (j = 0; j < roster.length; j++) {
          var at = movers.indexOf(roster[j]);
          if (at < 0 || at > i) meetEachOther(movers[i], roster[j], dt);
        }
      }
      for (i = 0; obstacles && i < skidding.length; i++) {
        var v = skidding[i];
        if (!walls.has(v)) walls.set(v, nearbySolids(halfLength(v.mesh) + 2 + 40 * dt, v.x, v.z));
        meetWalls(v, walls.get(v));
      }
    }
    skidding = skidding.filter(function (v) {
      var on = RC.vehicleImpact.slide(v.skid, headingOf(v), halfLength(v.mesh) * 2, dt);
      v.speed = Math.max(0, v.skid.vx * v.fx + v.skid.vz * v.fz);
      if (v.loose || v.wreck) {
        v.mesh.position.y = groundHeight(v.x, v.z);
        /* nobody drives it on: it rolls out */
        on = on || v.speed > 0.1;
      } else if (!on && runsInto(v)) {
        brakeHard(v, dt);
        on = true;
      }
      if (on) return true;
      v.skid = null;
      if (v.loose || v.wreck) v.speed = 0;
      else if (v.directPursuit) {
        var h = v.mesh.rotation.y;
        v.speed = Math.max(0, -Math.sin(h) * v.fx * v.speed - Math.cos(h) * v.fz * v.speed);
        v.fx = -Math.sin(h);
        v.fz = -Math.cos(h);
        v.knockYaw = v.wheelAngle = v.planT = v.turnPlanT = 0;
        v.move = v.turnPlan = null;
      } else RC.traffic.recover(v);
      return false;
    });
  }

  /* The player's car against every vehicle, each pair once per step.
     RC.vehicleImpact shares out speed and turning by mass and by where
     they touch; both are moved apart, the lighter one further. */
  function resolveVehicles(dt) {
    if (!isDriving()) return;            /* slideVehicles has the car he left */
    var mesh = drivenRoot();
    var shape = shapeOf(mesh);
    for (var i = 0; i < roster.length; i++) {
      var v = roster[i];
      if (v.dead && !v.wreck) continue;
      var dx = v.x - state.pos.x, dz = v.z - state.pos.z;
      if (dx * dx + dz * dz > 144) continue;
      var sinH = Math.sin(state.heading), cosH = Math.cos(state.heading);
      var me = RC.vehicleImpact.body(shape, state.pos.x, state.pos.z, state.heading,
        -sinH * state.speed + cosH * latVel, -cosH * state.speed - sinH * latVel, turning);
      var it = vehicleBody(v);
      var hit = touch(me, it, dt);
      if (!hit) continue;
      state.contact = true;
      policeTouch(v, hit);
      me.vx = -sinH * state.speed + cosH * latVel;
      me.vz = -cosH * state.speed - sinH * latVel;
      var crash = meet(me, it, v, hit, dt);
      var share = v.parked || (crash && crash.held) ? 1 : me.invMass / (me.invMass + it.invMass);
      var give = hit.pen * (1 - share);
      if (give && !shoveVehicle(v, -hit.nx * give, -hit.nz * give, 0)) share = 1;
      state.pos.x += hit.nx * hit.pen * share;
      state.pos.z += hit.nz * hit.pen * share;
      if (!crash) continue;
      state.speed = clamp(-me.vx * sinH - me.vz * cosH, -tuning.maxSpeed, tuning.maxSpeed);
      latVel = me.vx * cosH - me.vz * sinH;
      turning = me.yawRate;
      var fromBehind = -(hit.nx * v.fx + hit.nz * v.fz) >= Math.SQRT1_2;
      /* a cruiser turning into his quarter is braced for it and holds its line */
      if (!crash.held && !(v.directMode === 'pit' && !v.skid)) {
        if (v.skid || v.loose || v.wreck || crash.closing > CRASH_MIN_IMPACT) setSkid(v, it);
        else v.speed = Math.max(0, it.vx * v.fx + it.vz * v.fz);
      }
      var now = performance.now() / 1000;
      if (crash.closing <= CRASH_MIN_IMPACT || now - (v.crashAt || -1) < CRASH_GAP) continue;
      v.crashAt = lastCrashReport = now;
      /* Twice the change of speed: a hit on a standing car of the same
         weight then counts as fast as the player came. */
      var mine = crash.dvA * 2, its = crash.dvB * 2;
      crashDamage(mesh, mine);
      crashDamage(v.mesh, its);
      scatterImpact(hit, crash.closing, null);
      crashVisuals(mine, hit.nx, hit.nz, hit.pen, hit.x + hit.nx * CAR_RADIUS,
        hit.z + hit.nz * CAR_RADIUS, v, null, fromBehind ? its : null, its);
      if (RC.audio && typeof RC.audio.crash === 'function') {
        RC.audio.crash(clamp(crash.closing / CRASH_FULL_IMPACT, 0.12, 1));
      }
    }
  }

  /* Cars without a driver that stand about, for those who must steer round
     them: left by the player, or pushed there. The one he just left is
     known by its place in state. */
  function standing() {
    return roster.filter(function (r) {
      return r.loose && !r.parked && !r.own && (!r.block || r.block.hit) &&
        !dynamicStatics.some(function (d) { return d.mesh === r.mesh; });
    });
  }

  function crashDamage(mesh, impact) {
    var dmg = Math.min(COLLISION_DAMAGE_MAX,
      Math.max(0, impact - CRASH_MIN_IMPACT) * COLLISION_DAMAGE_PER_MS);
    if (dmg > 0) damageHealth(mesh, dmg);
  }

  /* A takedown cruiser's first touch must be felt, not just seen: the
     nose swings toward the cruiser's side (the push lands on the rear)
     and the car loses a share of its speed. The deflection eases in
     through sideTurn, so a driver who steers against it stays on the
     road and one who does not runs off it. Once per touch - police.js
     clears the latch when a new attempt starts. */
  function policeTouch(v, hit) {
    if (v.policeHitDone || v.directMode !== 'ram') return;   /* a PIT is left to the collision */
    v.policeHitDone = true;
    state.speed *= 1 - POLICE_HIT_SPEED_LOSS;
    var sinH = Math.sin(state.heading), cosH = Math.cos(state.heading);
    var nRight = hit.nx * cosH - hit.nz * sinH;
    var latOff = (v.x - state.pos.x) * cosH - (v.z - state.pos.z) * sinH;
    var yawSign = Math.abs(nRight) > 0.15 ? (nRight > 0 ? 1 : -1)
      : Math.abs(latOff) > 0.5 ? (latOff > 0 ? -1 : 1) : 1;
    sideTurn += yawSign * POLICE_HIT_TURN;
    if (RC.audio && typeof RC.audio.crash === 'function') {
      try { RC.audio.crash(POLICE_HIT_SOUND); } catch (e) {}
    }
  }

  function fixedHit(me, wall) {
    if (missingRail(wall)) return null;
    if (!me.rearStep) return bodyHit(me, wall);
    var hit = bodyHit(me, wall);
    var step = me.rearStep;
    step.heading = me.heading;
    step.x = me.x + 2.56 * Math.sin(me.heading);
    step.z = me.z + 2.56 * Math.cos(me.heading);
    var rear = bodyHit(step, wall);
    return rear && (!hit || rear.pen > hit.pen) ? rear : hit;
  }

  /* For a round trunk or shaft, find the nearest point of the car in
     its own axes. A square bounding box would snag the clear corners. */
  function bodyHit(me, wall) {
    if (!wall.round) return RC.vehicleImpact.contact(me, wall);
    var c = Math.cos(me.heading), s = Math.sin(me.heading);
    var dx = wall.x - me.x, dz = wall.z - me.z;
    var x = clamp(c * dx - s * dz, -me.hx, me.hx);
    var z = clamp(s * dx + c * dz, -me.hz, me.hz);
    var px = me.x + x * c + z * s, pz = me.z - x * s + z * c;
    var d = Math.hypot(px - wall.x, pz - wall.z);
    if (d >= wall.hx) return null;
    if (d < 1e-6) return RC.vehicleImpact.contact(me, wall);
    return { x: px, z: pz, nx: (px - wall.x) / d, nz: (pz - wall.z) / d, pen: wall.hx - d };
  }

  /* Use the shallowest separating axis for each short step. A velocity
     bias here can pick the distant end of a rail during a shallow scrape. */
  function resolveFixed(me, solids, contacts, sdt) {
    var sn = Math.sin(state.heading), cs = Math.cos(state.heading);
    me.heading = state.heading;
    var best = null;
    for (var pass = 0; pass < 3; pass++) {
      me.x = state.pos.x;
      me.z = state.pos.z;
      me.vx = me.vz = 0;
      best = deepestFixed(me, solids, best);
      if (!best) break;
      var wall = best.wall;
      state.contact = true;
      /* A timber wall the car can break costs what it holds, and no stop. */
      if (wall.obj && !wall.inner && RC.vehicleBreach) {
        var vx = -sn * state.speed + cs * latVel, vz = -cs * state.speed - sn * latVel;
        me.vx = vx;
        me.vz = vz;
        var on = RC.vehicleBreach.strike(wall.obj, best, me, 1 / me.invMass);
        if (on !== null) {
          state.speed *= on;
          latVel *= on;
          var lost = Math.hypot(vx, vz) * (1 - on);
          crashDamage(drivenRoot(), lost + CRASH_MIN_IMPACT);
          crashVisuals(lost + CRASH_MIN_IMPACT, best.nx, best.nz, best.pen,
            best.x + best.nx * CAR_RADIUS, best.z + best.nz * CAR_RADIUS, null, wall.obj, null);
          if (RC.audio && RC.audio.crash) RC.audio.crash(clamp(lost / CRASH_FULL_IMPACT, 0.4, 1));
          /* the same step goes on against what is left standing */
          var others = solids.filter(function (o) { return o.obj !== wall.obj; });
          solids.length = 0;
          Array.prototype.push.apply(solids, others.concat(nearbySolids(Math.hypot(me.hx, me.hz) + 2)
            .filter(function (o) { return o.obj === wall.obj; })));
          continue;
        }
        me.vx = me.vz = 0;
      }
      /* A garden wall or fence that gives way takes some speed and no more. */
      if (wall.door && wall.door.smash) {
        var wayX = -sn * state.speed + cs * latVel, wayZ = -cs * state.speed - sn * latVel;
        var closing = -(wayX * best.nx + wayZ * best.nz);
        if (closing > 0 && wall.door.smash(closing, -best.nx, -best.nz)) {
          state.speed *= 0.85;
          latVel *= 0.85;
          crashDamage(drivenRoot(), closing * 0.4);
          scatterImpact(best, closing, null);
          solids.splice(solids.indexOf(wall), 1);
          continue;
        }
      }
      var key = wall.key || wall;
      var fresh = !fixedContacts.has(key) && !contacts.has(key);
      /* A porch post or inner column that gives way costs its strength in
         speed and no more. */
      var column = wall.column;
      if ((wall.post !== undefined || column) && RC.buildingDamage) {
        var into = -((-sn * state.speed + cs * latVel) * best.nx + (-cs * state.speed - sn * latVel) * best.nz);
        var mass = 1 / me.invMass, energy = into > 0 ? 0.5 * mass * into * into : 0;
        var cost = energy && (column ? RC.buildingDamage.column(column.body, column.index, energy) :
          RC.buildingDamage.post(wall.porch, wall.post, energy, { nx: best.nx, nz: best.nz }));
        if (cost) {
          var kept = Math.sqrt(Math.max(0, 1 - cost / energy));
          state.speed *= kept;
          latVel *= kept;
          crashDamage(drivenRoot(), into * (1 - kept));
          if (RC.audio && RC.audio.crash) RC.audio.crash(clamp(into / CRASH_FULL_IMPACT, 0.2, 1));
          if (column) solids.splice(solids.indexOf(wall), 1);
          continue;
        }
      }
      contacts.add(key);
      state.pos.x += best.dx;
      state.pos.z += best.dz;
      me.vx = -sn * state.speed + cs * latVel;
      me.vz = -cs * state.speed - sn * latVel;
      me.yawRate = turning;
      var incomingX = me.vx, incomingZ = me.vz;
      var crash = RC.vehicleImpact.collide(me, wall, best);
      if (!crash) continue;
      state.speed = -sn * me.vx - cs * me.vz;
      latVel = cs * me.vx - sn * me.vz;
      turning = me.yawRate;
      var impact = crash.closing;
      if (!fresh || impact <= CRASH_MIN_IMPACT) continue;
      var now = performance.now() / 1000;
      if (now - lastCrashReport <= CRASH_REPORT_GAP) continue;
      lastCrashReport = now;
      crashDamage(drivenRoot(), impact);
      var damage = RC.buildingDamage, broken = !!(damage && !wall.inner && damage.covers(wall.obj));
      if (broken) {
        var touched = { x: best.x, z: best.z, nx: best.nx, nz: best.nz };
        var end = (best.x - me.x) * sn + (best.z - me.z) * cs < 0 ? -me.hz : me.hz;
        touched.bumper = { x: me.x + sn * end, z: me.z + cs * end, s: sn, c: cs, hx: me.hx,
          vx: incomingX, vz: incomingZ, travel: Math.hypot(incomingX, incomingZ) * sdt };
        var building = wall.obj;
        damage.hit(building, touched, impact, function (sizes) {
          return root && root.parent && wallSpot(building, touched.x + touched.nx * CAR_RADIUS,
            touched.z + touched.nz * CAR_RADIUS, touched.nx, touched.nz, sizes);
        }, function () {
          return paintedWindow(building, touched.x, touched.z, touched.nx, touched.nz);
        }, 1 / me.invMass);
      } else if (damage && wall.porch && wall.porch.name !== 'hospital') {
        damage.porch(wall.porch, { x: best.x, z: best.z, nx: best.nx, nz: best.nz }, impact,
          1 / me.invMass);
      } else if (wall.door && wall.door.bunker && RC.armyBunker && RC.armyBunker.carHit) {
        /* the army bunker takes its own bounded damage at the contact */
        RC.armyBunker.carHit({ x: best.x + best.nx * (best.pen + 0.06),
          y: groundHeight(best.x, best.z) + 0.6, z: best.z + best.nz * (best.pen + 0.06) },
          { x: best.nx, z: best.nz }, crash.energy);
      } else scatterImpact(best, impact, column ? column.body : wall.obj);
      crashVisuals(impact, best.nx, best.nz, best.pen,
        best.x + best.nx * CAR_RADIUS, best.z + best.nz * CAR_RADIUS, null, wall.obj, null);
      if (RC.audio && RC.audio.crash) RC.audio.crash(clamp(impact / CRASH_FULL_IMPACT, 0.12, 1));
    }
  }

  /* A person hit is soft — the body yields, so unlike a wall there is
     no push-out — but the impact is felt: a sharp speed loss, the
     contact flag and the crash sound. pedestrians.js calls this when the car runs
     a walker down; that module owns the fall and blood. */
  function personImpact() {
    var impact = Math.abs(state.speed);
    state.speed *= 0.85;
    state.contact = true;
    if (impact > CRASH_MIN_IMPACT && RC.audio && typeof RC.audio.crash === 'function') {
      RC.audio.crash(clamp(impact / CRASH_FULL_IMPACT, 0.12, 1));
    }
  }

  function interpolate(c, v) {
    if (v <= c[0][0]) return c[0][1];
    for (var i = 1; i < c.length; i++) {
      if (v <= c[i][0]) {
        var t = (v - c[i - 1][0]) / (c[i][0] - c[i - 1][0]);
        return c[i - 1][1] + (c[i][1] - c[i - 1][1]) * t;
      }
    }
    return c[c.length - 1][1];
  }

  /* Match the concrete pads of models/town-garage.js and dealership.js. */
  /* 'asphalt', 'concrete', 'gravel' or 'grass' */
  function surfaceAt(pos) {
    if (!RC.world || !RC.world.nearestRoad) return 'asphalt';
    var near = RC.world.nearestRoad(pos);
    var widths = RC.roads && RC.roads.widths;
    var half = near && widths && widths[near.class] ? widths[near.class] / 2 : RC.world.halfWidth;
    if (!near || near.dist <= half) return 'asphalt';
    var pavement = near.class === 'street' || near.class === 'arterial';
    if (onForecourt(pos)) return 'concrete';
    if (near.dist <= half + (pavement ? 3 : 0.6)) return pavement ? 'concrete' : 'gravel';
    return 'grass';
  }

  /* What each axle stands on, tyre by tyre, so that a verge is crossed a
     wheel at a time: its friction with the fitted tyres and the weather,
     and over all four the share on grass and the mean of those factors. */
  function underTyres(dt, tune) {
    /* water and snow, unless something is overhead */
    var weather = RC.roadGrip &&
      RC.roadGrip.under(dt, state.pos.x, state.pos.y + 2.5, state.pos.z);
    var sinH = Math.sin(state.heading), cosH = Math.cos(state.heading);
    var front = { mu: 0, n: 0, left: 0, right: 0 }, rear = { mu: 0, n: 0, left: 0, right: 0 };
    var grass = 0, tyres = 0, slick = 0;
    wheelRest.forEach(function (w) {
      var surface = surfaceAt({ x: state.pos.x + w.x * cosH + w.z * sinH,
        z: state.pos.z - w.x * sinH + w.z * cosH });
      var tyre = !tune ? 1 : surface === 'grass' ? tune.grass : tune.grip;
      var wet = weather ? RC.roadGrip.factor(surface, weather, tune) : 1;
      var axle = w.z < 0 ? front : rear;
      var grip = RC.data.physicsTuning.grip[DRY_GRIP[surface]] * tyre * wet;
      axle.mu += grip;
      axle.n++;
      axle[w.x < 0 ? 'left' : 'right'] += grip;
      if (surface === 'grass') grass++;
      tyres += tyre;
      slick += wet;
    });
    var n = wheelRest.length;
    /* each side's grip over the mean of the axle's two */
    function sides(axle) { return [2 * axle.left / axle.mu, 2 * axle.right / axle.mu]; }
    return { frontMu: front.mu / front.n, rearMu: rear.mu / rear.n,
      frontSides: sides(front), rearSides: sides(rear),
      grassFraction: grass / n, tyreGrip: tyres / n, slick: slick / n };
  }

  function onForecourt(pos) {
    var garage = RC.data.pois && RC.data.pois.garage;
    return (garage && Math.abs(pos.x - garage.x - 3) <= 3 && Math.abs(pos.z - garage.z) <= 10) ||
      (Math.abs(pos.x + 271) <= 19 && Math.abs(pos.z + 66) <= 22);
  }

  function buildInterior() {
    var g = new THREE.Group();
    g.name = 'car-interior';
    if (!RC.models || !RC.models.cockpit) return g;
    var c = RC.models.cockpit;
    var dash = c.dashboard();
    gaugeUpdate = dash.userData.updateGauges || null;
    g.add(dash);
    var wheelGroup = c.wheel();
    wheelSpin = wheelGroup.userData.wheel || null;
    g.add(wheelGroup);
    g.add(c.seat());
    var passenger = c.seat();
    passenger.position.x = 0.56;
    g.add(passenger);
    g.add(c.frame());
    var driver = c.driver && c.driver();
    if (driver) {
      g.add(driver);
      driverPose = driver.userData.update;
    }
    g.visible = false;
    return g;
  }

  /* Tyre marks and wheelspin smoke (RC.models.skid, when loaded). The
     skid module paints four rubber and four smoke maps lazily and
     shares them; effects own only their geometry and material, so
     recycling disposes those and never a map. Marks are world-space
     ribbon pieces recycled through a fixed ring and smoke is a fixed
     sprite pool, so a long drift adds no new textures. */
  function disposeMark(group) {
    if (!group) return;
    group.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
    if (group.parent) group.parent.remove(group);
  }

  function skidInit(scene) {
    skidScene = scene;
    skidApi = (RC.models && RC.models.skid) || null;
    if (!skidApi) return;
    /* Paint the shared maps while the game loads: the pool seeds cover
       the four smoke kinds, spread preload segments the rubber kinds. */
    for (var i = 0; i < PUFF_COUNT; i++) {
      var puff = skidApi.smokePuff(0.7, PUFF_OPACITY, i);
      puff.visible = false;
      puff.userData.life = 0;
      scene.add(puff);
      puffPool.push(puff);
    }
    for (var k = 0; k < 16; k++) {
      disposeMark(skidApi.segment(k * 3.1, k * 1.7,
        k * 3.1 + 1.3, k * 1.7 + 0.9, MARK_WIDTH, 0.5));
    }
    /* One mark and one puff stay in the scene for good, too faint to
       see, so their shaders are built while loading and never dropped. */
    warmMark = skidApi.strip([[0, 0], [0, 1]], 0.01, 0);
    warmMark.traverse(function (o) { o.frustumCulled = false; });
    warmMark.position.y = -3;
    scene.add(warmMark);
    var warmPuff = skidApi.smokePuff(0.01, 0, 0);
    warmPuff.frustumCulled = false;
    warmPuff.position.y = -3;
    scene.add(warmPuff);
    if (RC.effectsQuality) RC.effectsQuality.onChange(function (q) {
      if (q.particles) return;
      puffPool.forEach(function (puff) {
        puff.visible = false;
        puff.userData.life = 0;
      });
    });
  }

  function skidClear() {
    for (var i = 0; i < markPool.length; i++) disposeMark(markPool[i]);
    markPool = [];
    markNext = 0;
    for (var j = 0; j < markPts.length; j++) {
      markPts[j] = [];
      markLen[j] = 0;
    }
    for (var k = 0; k < puffPool.length; k++) {
      puffPool[k].visible = false;
      puffPool[k].userData.life = 0;
    }
  }

  function addMark(group) {
    if (!group || !group.children.length) return;
    skidScene.add(group);
    if (markPool.length < MARK_COUNT) {
      markPool.push(group);
      return;
    }
    disposeMark(markPool[markNext]);
    markPool[markNext] = group;
    markNext = (markNext + 1) % MARK_COUNT;
  }

  function emitPuff(x, z) {
    var fx = RC.effectsQuality;
    if (fx && (!fx.particles || fx.particles < 2 && (puffThin = !puffThin))) return;
    var puff = puffPool[puffNext];
    puffNext = (puffNext + 1) % puffPool.length;
    puff.position.set(x, 0.12, z);
    puff.scale.set(0.7, 0.7, 1);
    puff.material.opacity = PUFF_OPACITY;
    puff.userData.life = PUFF_LIFE;
    puff.visible = true;
  }

  /* World position of a wheel's contact patch, the same transform as
     the ground sampling under it. */
  function wheelWorld(i, out) {
    var w = wheelRest[i];
    var sinH = Math.sin(state.heading), cosH = Math.cos(state.heading);
    out.x = state.pos.x + w.x * cosH + w.z * sinH;
    out.z = state.pos.z - w.x * sinH + w.z * cosH;
    return out;
  }

  function skidUpdate(dt, driving) {
    if (!skidApi || !skidScene) return;
    /* Smoke colour is chosen when a puff is created; repaint the pool
       when day turns to night so a pool built by day does not stay
       light after dark. */
    var night = !!(RC.daycycle && RC.daycycle.isNight && RC.daycycle.isNight());
    if (night !== skidNight) {
      skidNight = night;
      var col = night ? 0x4a5468 : 0xf0f2f3;
      for (var p = 0; p < puffPool.length; p++) {
        puffPool[p].material.color.setHex(col);
      }
    }
    for (var q = 0; q < puffPool.length; q++) {
      var puff = puffPool[q];
      if (puff.userData.life <= 0) continue;
      puff.userData.life -= dt;
      if (puff.userData.life <= 0) {
        puff.visible = false;
        continue;
      }
      var age = 1 - puff.userData.life / PUFF_LIFE;
      puff.material.opacity = PUFF_OPACITY * (1 - age);
      var s = 0.7 * (1 + 2 * age);
      puff.scale.set(s, s, 1);
      puff.position.y += dt * 0.45;
    }
    /* Only the player's own sedan leaves marks, and only on paved
       ground: grass deforms under a tyre, so it takes neither rubber
       nor white tyre smoke. A hidden root means he drives a foreign
       car whose wheels these are not. Front wheels mark under drive
       slip, rear wheels under a handbrake or power slide. */
    var active = driving && tyreCar === root && !groundGrass;
    var frontOn = active && state.wheelSlip > 0.2;
    var rearOn = active && ((state.handbrake && Math.abs(state.speed) > 1.5) ||
      (sliding && Math.abs(latVel) > 1.2));
    var wp = { x: 0, z: 0 };
    /* Timed, not per frame: the pool lasts a full puff life for two wheels. */
    puffWait -= dt;
    var puffNow = puffWait <= 0;
    if (puffNow) puffWait = PUFF_LIFE * 2 / PUFF_COUNT;
    var backX = Math.sin(state.heading), backZ = Math.cos(state.heading);
    /* Piece length follows speed: a fifth of a second of travel, never
       shorter than 1.5 m, so the end fades of neighbouring pieces stay
       rare and a slow slide leaves a continuous mark, not a dashed one. */
    var target = clamp(state.groundSpeed * 0.2, 1.5, 3.0);
    for (var i = 0; i < wheelRest.length && i < 4; i++) {
      var w = wheels[i];
      var axle = w && w.userData ? w.userData.axle : null;
      var front = axle ? axle === 'front' : wheelRest[i].z < 0;
      var on = front ? frontOn : rearOn;
      wheelWorld(i, wp);
      if (on) {
        var pts = markPts[i];
        if (pts.length) {
          var lp = pts[pts.length - 1];
          markLen[i] += Math.hypot(wp.x - lp[0], wp.z - lp[1]);
        }
        pts.push([wp.x, wp.z]);
        if (pts.length > 240) pts.shift();
        if (puffNow) {
          /* behind and just outside the tyre, or the body hides it */
          var out = wheelRest[i].x < 0 ? -0.45 : 0.45;
          emitPuff(wp.x + backX * 0.35 + backZ * out,
            wp.z + backZ * 0.35 - backX * out);
        }
        if (markLen[i] >= target && pts.length >= 2) {
          addMark(skidApi.strip(pts, MARK_WIDTH, 0.6));
          /* Keep the last 0.45 m: the next piece's end fade then lands
             exactly on this one's, and two complementary smoothstep
             fades sum to full density instead of leaving a pale joint
             that reads as a dashed trail on grass. */
          var keep = [pts[pts.length - 1]], back = 0;
          for (var k = pts.length - 2; k >= 0 && back < 0.45; k--) {
            back += Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
            keep.unshift(pts[k]);
          }
          markPts[i] = keep;
          markLen[i] = 0;
        }
      } else if (markPts[i].length) {
        if (markPts[i].length >= 2) {
          addMark(skidApi.strip(markPts[i], MARK_WIDTH, 0.6));
        }
        markPts[i] = [];
        markLen[i] = 0;
      }
    }
  }

  /* Crash damage: concatenates indexed and non-indexed geometries that
     share a material into one buffer, so a merged part draws once per
     material. Source clones are disposed after their data is copied. */
  function mergeGeoms(list) {
    var pos = [], norm = [], uv = [], idx = [], offset = 0;
    for (var i = 0; i < list.length; i++) {
      var g = list[i], p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
      for (var v = 0; v < p.count; v++) {
        pos.push(p.getX(v), p.getY(v), p.getZ(v));
        norm.push(n.getX(v), n.getY(v), n.getZ(v));
        if (u) uv.push(u.getX(v), u.getY(v)); else uv.push(0, 0);
      }
      if (g.index) {
        for (var k = 0; k < g.index.count; k++) idx.push(g.index.getX(k) + offset);
      } else {
        for (var k2 = 0; k2 < p.count; k2++) idx.push(k2 + offset);
      }
      offset += p.count;
      g.dispose();
    }
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    out.setIndex(idx);
    return out;
  }

  /* Bakes a crashPart group into one mesh per material, in the part's
     own frame (the group origin is the surviving fastener). */
  function mergePart(group) {
    group.updateMatrixWorld(true);
    var byMat = [];
    group.traverse(function (o) {
      if (!o.isMesh) return;
      var g = o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      var entry = null;
      for (var i = 0; i < byMat.length; i++) {
        if (byMat[i].material === o.material) entry = byMat[i];
      }
      if (!entry) {
        entry = { material: o.material, geoms: [] };
        byMat.push(entry);
      }
      entry.geoms.push(g);
    });
    return byMat.map(function (e) {
      return { geometry: mergeGeoms(e.geoms), material: e.material };
    });
  }

  function decalMaterial(map) {
    return new THREE.MeshStandardMaterial({
      map: map, transparent: true, roughness: 1, metalness: 0,
      depthWrite: false, polygonOffset: true,
      polygonOffsetFactor: -4, polygonOffsetUnits: -4
    });
  }

  function buildDamageAssets() {
    var dec = RC.models && RC.models.decals;
    var veh = RC.models && RC.models.vehicles;
    if (dec && typeof dec.dentTexture === 'function') {
      decalGeo = new THREE.PlaneGeometry(1, 1);
      for (var i = 0; i < 3; i++) {
        dentMats.push(decalMaterial(dec.dentTexture(i * 7 + 1)));
      }
      if (RC.wallImpact) {
        impactMats = [RC.wallImpact.plaster, RC.wallImpact.brick].map(function (mark) {
          var m = decalMaterial(mark.texture());
          m.color.setHex(0xaaaaaa);
          return m;
        });
      }
    }
    if (veh && typeof veh.crashPart === 'function') {
      partModels = { wheel: mergePart(veh.crashPart('wheel')) };
    }
    buildPanels();
  }

  /* Cuts the panels out of the own sedan's body, once. A simple sedan
     without the packed body keeps its one piece. */
  function buildPanels() {
    var cutter = RC.models && RC.models.sedanParts;
    var packed = false;
    exterior.traverse(function (o) { if (o.name === 'body-paint') packed = true; });
    if (!cutter || !packed) return;
    panels = mounts(cutter.attach(exterior.children[0]), true);
  }

  function mounts(pivots, own) {
    var set = {};
    Object.keys(pivots).forEach(function (name) {
      var pivot = pivots[name], box = new THREE.Box3();
      pivot.children.forEach(function (o) {
        if (!o.isMesh) return;
        /* the arrest scene opens the door in all skins called body... */
        if (own) o.name = 'body-' + o.name;
        o.geometry.computeBoundingBox();
        box.union(o.geometry.boundingBox.clone().translate(o.position));
      });
      var center = box.getCenter(new THREE.Vector3());
      var size = box.getSize(new THREE.Vector3());
      var ground = flattest(pivot, center, PANELS[name].lie);
      set[name] = { pivot: pivot, center: center, lie: ground.turn,
        half: ground.half, hangs: false, work: 0,
        reach: Math.max(size.x * (PANELS[name].lie ? 0 : 1), size.z) / 2 + 0.05 };
    });
    return set;
  }

  function panelsFor(car) {
    return car === root ? panels : takenPanels.get(car);
  }

  /* How a torn-off panel rests: tipped to where it is lowest, because a
     hood keeps its slope and would stand on its front edge. half is the
     height of its center over the ground then. */
  function flattest(pivot, center, lie) {
    var v = new THREE.Vector3(), best = null;
    for (var tip = -0.4; tip <= 0.41; tip += 0.05) {
      var turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(tip, 0, lie));
      var low = Infinity, high = -Infinity;
      pivot.children.forEach(function (o) {
        if (!o.isMesh) return;
        var at = o.geometry.attributes.position;
        for (var i = 0; i < at.count; i++) {
          v.fromBufferAttribute(at, i).add(o.position).sub(center).applyQuaternion(turn);
          low = Math.min(low, v.y);
          high = Math.max(high, v.y);
        }
      });
      if (!best || high - low < best.height) best = { turn: turn, half: -low, height: high - low };
    }
    return best;
  }

  var DECAL_FWD = null;
  /* One decal quad on a parent, oriented along a world normal. The
     list is capped: the oldest decal is removed (geometry and
     materials are shared, so removal disposes nothing). */
  function addDecal(list, max, mats, parent, wx, wy, wz, nx, ny, nz, size, seed, name, height) {
    if (!decalGeo || !mats.length || !parent) return;
    if (!DECAL_FWD) DECAL_FWD = new THREE.Vector3(0, 0, 1);
    freshChain(parent);
    var q = new THREE.Quaternion();
    parent.getWorldQuaternion(q).invert();
    var local = parent.worldToLocal(new THREE.Vector3(wx, wy, wz));
    var n = new THREE.Vector3(nx, ny, nz).applyQuaternion(q).normalize();
    var mesh = new THREE.Mesh(decalGeo, mats[Math.abs(seed) % mats.length]);
    mesh.name = name;
    mesh.position.copy(local);
    mesh.quaternion.setFromUnitVectors(DECAL_FWD, n);
    mesh.scale.set(size, height || size, 1);
    mesh.renderOrder = 1;
    parent.add(mesh);
    list.push(mesh);
    if (list.length > max) {
      var old = list.shift();
      if (old.parent) old.parent.remove(old);
    }
  }

  /* Spawns a shared-geometry clone of the merged wheel that falls,
     tumbles and comes to rest on the ground. */
  function spawnPart(x, y, z, nx, nz, impact) {
    if (!partModels || !partModels.wheel) return;
    var scene = root && root.parent;
    if (!scene) return;
    var g = new THREE.Group();
    g.name = 'looseWheel';
    var model = partModels.wheel;
    for (var i = 0; i < model.length; i++) {
      g.add(new THREE.Mesh(model[i].geometry, model[i].material));
    }
    g.position.set(x, y, z);
    scene.add(g);
    var h = Math.sin(x * 12.9898 + z * 78.233 + impact * 37.719) * 43758.5453;
    var rnd = h - Math.floor(h);
    var sinH = Math.sin(state.heading), cosH = Math.cos(state.heading);
    addPart({
      mesh: g, lie: WHEEL_LIE, half: 0.10,
      vx: -sinH * state.speed * 0.35 + nx * impact * 0.22 + (rnd - 0.5) * 1.5,
      vy: 1.4 + impact * 0.12 + rnd,
      vz: -cosH * state.speed * 0.35 + nz * impact * 0.22 + (rnd - 0.5) * 1.5,
      ax: (rnd - 0.5) * 9, ay: (rnd - 0.5) * 6, az: (rnd - 0.5) * 9,
      bounces: 0, rest: false, settle: 0, flat: null
    });
  }

  function addPart(part) {
    parts.push(part);
    if (parts.length > PART_MAX) {
      var old = parts.shift();
      if (RC.vehicleDamage) RC.vehicleDamage.drop(old);
      if (old.mesh.parent) old.mesh.parent.remove(old.mesh);
    }
  }

  function updateParts(dt) {
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i], m = p.mesh, w = p.wall;
      if (RC.vehicleDamage) {
        if (p.settle < 1) RC.vehicleDamage.collide(p);
        if (m.name === 'looseWheel') RC.vehicleDamage.shadow(p);
      }
      if (w && p.settle < 1) {
        var gap = (m.position.x - w.x) * w.nx + (m.position.z - w.z) * w.nz;
        var push = Math.max(0, w.reach - gap) * Math.min(1, dt * 6);
        m.position.x += w.nx * push;
        m.position.z += w.nz * push;
      }
      if (p.rest) {
        /* Settle onto a flat lie: a wheel standing on edge reads as a
           bug, so ease the axle upright (local X to world Y); a door
           comes down on its inside, the other panels lie as they were. */
        if (p.settle < 1) {
          if (!p.flat) {
            var yaw = Math.atan2(m.position.x - state.pos.x, m.position.z - state.pos.z);
            p.flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw)
              .multiply(p.lie);
          }
          var ease = Math.min(1, dt * 2.5 / (1 - p.settle));
          p.settle = Math.min(1, p.settle + dt * 2.5);
          m.quaternion.slerp(p.flat, ease);
          var restY = groundHeight(m.position.x, m.position.z) + p.half;
          m.position.y += (restY - m.position.y) * ease;
        }
        continue;
      }
      p.vy -= PART_GRAVITY * dt;
      var m = p.mesh;
      m.position.x += p.vx * dt;
      m.position.y += p.vy * dt;
      m.position.z += p.vz * dt;
      m.rotation.x += p.ax * dt;
      m.rotation.y += p.ay * dt;
      m.rotation.z += p.az * dt;
      var floor = groundHeight(m.position.x, m.position.z) + 0.18;
      if (m.position.y <= floor) {
        m.position.y = floor;
        if (p.bounces < 2 && Math.abs(p.vy) > 1.2) {
          p.vy = -p.vy * 0.32;
          p.vx *= 0.55; p.vz *= 0.55;
          p.ax *= 0.5; p.ay *= 0.5; p.az *= 0.5;
          p.bounces++;
        } else {
          p.vx = p.vy = p.vz = p.ax = p.ay = p.az = 0;
          p.rest = true;
        }
      }
    }
  }

  /* Hides the wheel nearest the contact and sends a clone tumbling.
     Works on the player's sedan and on a rammed traffic car (their
     models expose the same wheel pivots). */
  /* A box model has no body of its own apart from the wheels: gather one,
     so that it can sag over a damaged corner. */
  function sprungOf(mesh, list) {
    if (mesh.userData.sprung) return mesh.userData.sprung;
    var body = new THREE.Group();
    body.name = 'sprung';
    mesh.children.slice().forEach(function (c) {
      if (list.indexOf(c) < 0 && c.name !== 'contact-shadow') body.add(c);
    });
    mesh.add(body);
    return (mesh.userData.sprung = body);
  }

  /* A car as models/wheel-damage.js takes it. */
  function wheelRig(mesh) {
    if (mesh === root) return { car: root, body: bodyTilt, wheels: sedanRest || [] };
    var list = mesh.userData.wheels || [], hurt = mesh.userData.wheelDamage;
    return { car: mesh, body: list[0] && list[0].parent.userData.paint ? list[0].parent : sprungOf(mesh, list),
      wheels: list.map(function (w, i) {
        var restY = hurt ? hurt.wheels[i].restY : mesh === tyreCar && chassis ? wheelRest[i].restY : w.position.y;
        return { x: w.position.x, z: w.position.z, node: w, restY: restY };
      }) };
  }

  /* The wheel nearest a hard blow is punctured, bent or torn off. */
  function damageWheel(carX, carZ, nx, nz, impact, veh, rearHit) {
    var car = veh && veh.mesh && veh.mesh.userData && veh.mesh.userData.wheels ? veh.mesh : drivenRoot();
    if (!car || RC.cheats && RC.cheats.protectsVehicle(car)) return;
    var list = car === root ? wheels : car.userData.wheels;
    if (!list || list.length < 2) return;
    car.updateWorldMatrix(true, false);
    var at = car.worldToLocal(new THREE.Vector3(carX, car.getWorldPosition(new THREE.Vector3()).y, carZ));
    var rig = wheelRig(car);
    var hit = RC.models.wheelDamage.strike(rig, at, impact, rearHit, car === root || !veh ? WHEELS_LOST_MAX : 1);
    if (!hit) return;
    if (car !== drivenRoot()) RC.models.wheelDamage.pose(rig);
    if (!hit.lost || !partModels || !partModels.wheel) return;
    var best = hit.index, wp = new THREE.Vector3();
    list[best].getWorldPosition(wp);
    var bx = wp.x, bz = wp.z;
    dents = dents.filter(function (d) {
      var owner = d.parent;
      while (owner && owner !== car) owner = owner.parent;
      if (!owner || d.getWorldPosition(new THREE.Vector3()).distanceTo(wp) > WHEEL_DENT_RADIUS) return true;
      d.parent.remove(d);
      return false;
    });
    list[best].visible = false;
    lostPivots.push(list[best]);
    spawnPart(bx, 0.34, bz, nx, nz, impact);
  }

  /* Loosens or tears off the panel that took the hit. The next one on
     that side only comes loose: a car falls apart crash by crash. */
  /* car, heading and speed: of the car the panels are on, his or another */
  function damagePanels(set, car, heading, speed, nx, nz, impact, cx, cz) {
    if (!set || impact < DENT_IMPACT || RC.cheats && RC.cheats.protectsVehicle(car)) return;
    var sinH = Math.sin(heading), cosH = Math.cos(heading);
    var ahead = nx * sinH + nz * cosH, right = -nx * cosH + nz * sinH;
    var side = Math.abs(ahead) >= Math.abs(right) ? (ahead > 0 ? 'front' : 'rear') :
      (right > 0 ? 'right' : 'left');
    var left = PANELS_AT[side].filter(function (name) { return set[name] && set[name].pivot.visible; });
    if (!left.length) return;
    var load = impact * impact - MOUNT_YIELD;
    if (load <= 0) return;
    var first = set[left[0]];
    first.work += load;
    if (first.work < MOUNT_LOOSE) return;
    if (first.work < MOUNT_BREAK) {
      first.hangs = true;
      return;
    }
    dropPanel(first, car, heading, speed, nx, nz, impact, cx, cz);
    /* Only a single severe hit can also pop the latch behind it. */
    if (left.length > 1 && load >= MOUNT_BREAK) {
      var next = set[left[1]];
      next.work = MOUNT_LOOSE;
      next.hangs = true;
    }
  }

  function dropPanel(p, car, heading, speed, nx, nz, impact, cx, cz) {
    var scene = root.parent;
    freshChain(p.pivot);
    var at = p.pivot.localToWorld(p.center.clone());
    /* no dent may float where the panel was, or fall with it */
    dents = dents.filter(function (d) {
      if (d.parent !== p.pivot && (d.parent !== (car === root ? bodyTilt : car) ||
          d.getWorldPosition(new THREE.Vector3()).distanceTo(at) > 1.1)) return true;
      d.parent.remove(d);
      return false;
    });
    var g = new THREE.Group(), skin = p.pivot.clone();
    g.name = 'loosePanel';
    skin.position.copy(p.center).negate();
    skin.rotation.set(0, 0, 0);
    g.add(skin);
    g.position.copy(at);
    p.pivot.getWorldQuaternion(g.quaternion);
    p.pivot.getWorldScale(g.scale);
    p.pivot.visible = false;
    p.hangs = false;
    lostPivots.push(p.pivot);
    scene.add(g);
    /* off to one side along the obstacle, clear of the car */
    var toss = (Math.random() < 0.5 ? -1 : 1) * (2 + Math.random() * 1.2);
    var carry = speed * 0.35;
    addPart({
      /* the face of the obstacle: the panel stays on this side of it */
      wall: { nx: nx, nz: nz, x: cx - nx * CAR_RADIUS, z: cz - nz * CAR_RADIUS, reach: p.reach },
      mesh: g, lie: p.lie, half: p.half * g.scale.y,
      vx: -Math.sin(heading) * carry + nx * 0.6 - nz * toss,
      vy: 1.6 + impact * 0.1,
      vz: -Math.cos(heading) * carry + nz * 0.6 + nx * toss,
      ax: (Math.random() - 0.5) * 7, ay: (Math.random() - 0.5) * 5, az: (Math.random() - 0.5) * 7,
      bounces: 0, rest: false, settle: 0, flat: null
    });
  }

  /* A loose panel hangs open and rattles with the speed. */
  function updatePanels(dt) {
    swingT += dt;
    var driven = drivenRoot();
    rattle(panelsFor(driven), state.speed, dt);
    takenPanels.forEach(function (set, car) {
      if (!car.parent) return void takenPanels.delete(car);   /* despawned */
      if (car === driven || !set) return;
      var v = roster.find(function (r) { return r.mesh === car; });
      rattle(set, v && v.speed || 0, dt);
    });
    if (driven !== root) rattle(panels, 0, dt);
  }

  function rattle(set, speed, dt) {
    if (!set) return;
    var shake = Math.min(1, Math.abs(speed) / 20) * 0.05;
    for (var name in set) {
      var p = set[name];
      if (!p.hangs) continue;
      var axis = PANELS[name].axis;
      var to = PANELS[name].open + shake * Math.sin(swingT * 11);
      p.pivot.rotation[axis] += (to - p.pivot.rotation[axis]) * Math.min(1, dt * 9);
    }
  }

  /* The panel of the driven car this mesh belongs to, or null. */
  function panelOf(o) {
    var set = panelsFor(drivenRoot());
    while (o && set) {
      for (var name in set) if (set[name].pivot === o) return o;
      o = o.parent;
    }
    return null;
  }

  function closePanels(set) {
    for (var name in set || {}) {
      set[name].hangs = false;
      set[name].work = 0;
      set[name].pivot.rotation.set(0, 0, 0);
    }
  }

  var crashRay = null;
  /* matrixWorld only refreshes at render, but impacts resolve inside
     the physics substeps — refresh the ancestor chain so rays and
     world-to-local conversions use this frame's transform. Raycast
     targets also need their subtree refreshed (updateMatrixWorld). */
  function freshChain(o) {
    var chain = [], p = o;
    while (p) { chain.unshift(p); p = p.parent; }
    for (var i = 0; i < chain.length; i++) {
      var n = chain[i];
      n.updateMatrix();
      if (n.parent) n.matrixWorld.multiplyMatrices(n.parent.matrixWorld, n.matrix);
      else n.matrixWorld.copy(n.matrix);
    }
  }

  /* First surface hit along a horizontal ray, in world space, skipping
     our own decals and loose parts. Used once per reported crash to
     land decals exactly on the visual surface — the collision circle
     edge floats off the bodywork and inside walls. */
  function surfacePoint(ox, oy, oz, dx, dz, target) {
    if (!crashRay) crashRay = new THREE.Raycaster();
    freshChain(target);
    target.updateMatrixWorld(true);
    crashRay.set(new THREE.Vector3(ox, oy, oz), new THREE.Vector3(dx, 0, dz).normalize());
    crashRay.near = 0;
    crashRay.far = 6;
    var hits = crashRay.intersectObject(target, true);
    for (var i = 0; i < hits.length; i++) {
      var h = hits[i];
      if (!h.face) continue;
      /* a ray also meets hidden things: panels and wheels that are gone */
      var shown = h.object;
      while (shown && shown.visible && shown !== target) shown = shown.parent;
      /* Cockpit view hides the entire target, but it still takes damage. */
      if (shown !== target) continue;
      var panel = panelOf(h.object);
      if (h.object.name === 'crashDent' || h.object.name === 'wallMark' ||
          h.object.name === 'looseWheel') continue;
      var q = h.object.getWorldQuaternion(new THREE.Quaternion());
      var n = h.face.normal.clone().applyQuaternion(q);
      return { x: h.point.x, y: h.point.y, z: h.point.z, nx: n.x, ny: n.y, nz: n.z,
        object: h.object, panel: panel };
    }
    return null;
  }

  /* Where a mark fits on the wall the car ran into: the nearest place
     to the contact with nothing but solid wall under all of the mark,
     or null. The walls stand on the footprint; doors, plinths, signs
     and framed windows stand in front of it. The other windows are
     only painted in the repeating facade picture (buildings.js
     facadeMat): two by two in each, frame included at 11 to 53 of 64
     across and 11 to 57 up. */
  function wallSpot(obj, cx, cz, nx, nz, sizes) {
    sizes = sizes || MARK_SIZES;
    if (!crashRay) crashRay = new THREE.Raycaster();
    freshChain(obj);
    obj.updateMatrixWorld(true);
    var body = obj.levels ? obj.levels[0].object : obj;
    var at = obj.worldToLocal(new THREE.Vector3(cx, 0, cz));
    var out = new THREE.Vector3(nx, 0, nz)
      .transformDirection(obj.matrixWorld.clone().invert());
    var facesZ = Math.abs(out.z) > Math.abs(out.x);
    out.set(facesZ ? 0 : Math.sign(out.x), 0, facesZ ? Math.sign(out.z) : 0);
    var size = obj.userData.size;
    var wall = (facesZ ? size.z : size.x) / 2, end = (facesZ ? size.x : size.z) / 2;
    var mid = clamp(facesZ ? at.x : at.z, -end, end);
    var seen = {}, from = 3;
    /* A home has a porch in front of its wall, and its walls need not stand
       at the edge of its size: take the wall from the plan, and look from
       inside the porch. A wall the car did not reach gets no mark. */
    if (obj.userData.plan) {
      var side0 = facesZ ? out.z : out.x, best = -Infinity;
      obj.userData.plan.outline.forEach(function (c, i, all) {
        var e = all[(i + 1) % all.length], k = facesZ ? 1 : 0, m = 1 - k;
        if (c[k] === e[k] && mid >= Math.min(c[m], e[m]) && mid <= Math.max(c[m], e[m])) {
          best = Math.max(best, c[k] * side0);
        }
      });
      if (Math.abs(best - wall) > 0.5) return null;
      wall = best;
      from = 1;
    }

    function place(along, y, off) {
      return new THREE.Vector3(facesZ ? along : out.x * (wall + off), y,
        facesZ ? out.z * (wall + off) : along).applyMatrix4(obj.matrixWorld);
    }
    function solid(along, y) {
      var key = Math.round(along * 100) + ',' + Math.round(y * 100);
      if (key in seen) return seen[key];
      crashRay.set(place(along, y, from),
        out.clone().negate().transformDirection(obj.matrixWorld));
      crashRay.near = 0;
      crashRay.far = from + 0.04;
      var h = crashRay.intersectObject(body, true)[0];
      var ok = !!h && h.distance > from - 0.04;
      if (ok) {
        var m = h.object.material;
        var map = (Array.isArray(m) ? m[h.face.materialIndex] : m).map;
        /* Facades with painted windows are 128 px pictures; brick and siding
           repeat too, but are larger and bare. */
        if (map && map.wrapS === THREE.RepeatWrapping && map.image.width === 128) {
          var u = h.uv.x * map.repeat.x * 2, v = h.uv.y * map.repeat.y * 2;
          u = (u - Math.floor(u)) * 64;
          v = (v - Math.floor(v)) * 64;
          ok = u < 10.5 || u > 53.5 || v < 10.5 || v > 57.5;
        }
      }
      return (seen[key] = ok);
    }
    function clear(along, low, w, h) {
      var cols = Math.ceil(w / 0.1 - 0.01), rows = Math.ceil(h / 0.1 - 0.01);
      for (var a = 0; a <= cols; a++) {
        for (var b = 0; b <= rows; b++) {
          if (!solid(along + w * (a / cols - 0.5), low + h * b / rows)) return false;
        }
      }
      return true;
    }
    for (var s = 0; s < sizes.length; s++) {
      /* a size is a width (half as high), or [width, height] */
      var w = sizes[s][0] || sizes[s], h = sizes[s][1] || w / 2;
      for (var d = 0; d <= MARK_REACH; d += 0.05) {
        for (var side = 1; side >= (d ? -1 : 1); side -= 2) {
          for (var l = 0; l < MARK_LOWS.length; l++) {
            var low = MARK_LOWS[l];
            if (!clear(mid + side * d, low, w, h)) continue;
            var p = place(mid + side * d, low + h / 2, 0.03);
            var n = out.transformDirection(obj.matrixWorld);
            return { x: p.x, y: p.y, z: p.z, nx: n.x, ny: n.y, nz: n.z, w: w, h: h };
          }
        }
      }
    }
    return null;
  }

  /* The ground-floor window painted on a facade where the car struck, or
     beside it: { x, y, z, nx, nz, w, h } in the world, or null. */
  function paintedWindow(obj, cx, cz, nx, nz) {
    if (!crashRay) crashRay = new THREE.Raycaster();
    freshChain(obj);
    obj.updateMatrixWorld(true);
    var body = obj.levels ? obj.levels[0].object : obj;
    var out = new THREE.Vector3(nx, 0, nz).normalize();
    var along = new THREE.Vector3(out.z, 0, -out.x);
    var base = obj.getWorldPosition(new THREE.Vector3()).y;
    /* how far into the window cell of the picture a ray lands, 0 to 64 */
    function look(a) {
      crashRay.set(new THREE.Vector3(cx + along.x * a + out.x * 2, base + 1.4,
        cz + along.z * a + out.z * 2), out.clone().negate());
      crashRay.near = 0;
      crashRay.far = 4;
      var h = crashRay.intersectObject(body, true)[0];
      if (!h) return null;
      var m = h.object.material;
      var map = (Array.isArray(m) ? m[h.face.materialIndex] : m).map;
      if (!map || map.wrapS !== THREE.RepeatWrapping || map.image.width !== 128) return null;
      var u = h.uv.x * map.repeat.x * 2, v = h.uv.y * map.repeat.y * 2;
      return { u: (u - Math.floor(u)) * 64, v: (v - Math.floor(v)) * 64, rawU: u, rawV: v,
        point: h.point };
    }
    var a, first = null;
    for (var i = 0; i < 12 && !first; i++) {
      a = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.25;
      var seen = look(a);
      if (seen && seen.u > 12 && seen.u < 52 && seen.v > 12 && seen.v < 56) first = seen;
    }
    if (!first) return null;
    var next = look(a + 0.05) || look(a - 0.05);
    if (!next) return null;
    var cell = 64 * 0.05 / (Math.abs(next.rawU - first.rawU) * 64);   /* m */
    var sign = (next.rawU - first.rawU) * (look(a + 0.05) ? 1 : -1) > 0 ? 1 : -1;
    var shift = sign * (32 - first.u) / 64 * cell;
    crashRay.set(new THREE.Vector3(first.point.x, base + 2.4, first.point.z).addScaledVector(out, 2),
      out.clone().negate());
    var above = crashRay.intersectObject(body, true)[0];
    if (!above) return null;
    var map = (Array.isArray(above.object.material) ?
      above.object.material[above.face.materialIndex] : above.object.material).map;
    if (!map) return null;
    var rise = Math.abs(above.uv.y * map.repeat.y * 2 - first.rawV) / 1;   /* cells per metre */
    if (rise < 0.01) return null;
    var cellUp = 1 / rise;
    return { x: first.point.x + along.x * shift, y: first.point.y + (34 - first.v) / 64 * cellUp,
      z: first.point.z + along.z * shift, nx: out.x, nz: out.z,
      w: cell * 37 / 64, h: cellUp * 41 / 64 };
  }

  /* A later hit can land on the lip of an empty arch. The flat decal
     would span the gap even though the ray missed the detached wheel. */
  function nearMissingWheel(car, hit) {
    var list = car === root ? wheels : car.userData.wheels;
    if (!list || !lostPivots.length) return false;
    for (var i = 0; i < list.length; i++) {
      if (lostPivots.indexOf(list[i]) < 0) continue;
      var center = list[i].getWorldPosition(new THREE.Vector3());
      if (center.distanceTo(hit) <= WHEEL_DENT_RADIUS) return true;
    }
    return false;
  }

  function scatterImpact(hit, speed, obj) {
    if (!RC.impactDebris || speed < DETACH_IMPACT) return;
    var name = obj && obj.name;
    var kind = 'metal';
    /* the garage's sign post, benches and lift are not its brickwork */
    if ((BUILDING_NAMES[name] && !obj.userData.fitting) || name === 'silo') kind = 'masonry';
    if ((name === 'home' && obj.userData.kind === 'cottage') ||
        name === 'fence' || name === 'barn' || /^tree_/.test(name)) kind = 'timber';
    var point = { x: hit.x, y: groundHeight(hit.x, hit.z) + 0.55, z: hit.z };
    var normal = { x: hit.nx, y: 0, z: hit.nz };
    RC.impactDebris.emit(kind, point, normal, speed);
    // Harder blows also scatter broken lamp glass at bumper height.
    if (!RC.vehicleDamage && speed >= DETACH_IMPACT * 2) RC.impactDebris.emit('glass', point, normal, speed);
  }

  /* Visual damage for one reported impact: dents on both cars, a
     masonry mark on a building, a panel loose or off the own car, a wheel
     off in a hard hit. Light bumps
     below the thresholds leave nothing. */
  /* The mounts of a car that is not his own sedan, made at its first knock. */
  function mountsOf(car) {
    if (car === root) return panels;
    if (!takenPanels.has(car)) {
      if (car.userData.unmerge) car.userData.unmerge();
      var pivots = RC.models.sedanParts.attachRoad(car);
      takenPanels.set(car, pivots && mounts(pivots, false));
    }
    return takenPanels.get(car);
  }

  /* The other car in a crash: its bodywork folds and breaks like his. The
     blow goes into it against the way it pushes him. True if the skin gave. */
  function damageOther(v, nx, nz, impact, x, z) {
    if (!RC.vehicleDamage || impact < SCUFF_IMPACT) return false;
    var car = v.mesh, set = mountsOf(car);
    var bent = RC.vehicleDamage.hit(car, { x: x, y: groundHeight(x, z) + 0.6, z: z },
      { x: -nx, z: -nz }, impact);
    damagePanels(set, car, Math.atan2(-v.fx, -v.fz), v.speed || 0, -nx, -nz, impact,
      x - nx * CAR_RADIUS, z - nz * CAR_RADIUS);
    return bent > 0;
  }

  function crashVisuals(impact, nx, nz, pen, cx, cz, veh, obj, rearSpeed, vehImpact) {
    if (!decalGeo && !partModels) return;
    /* the skin folds before anything moves off its mount */
    var bent = 0, self = drivenRoot();
    var spared = RC.cheats && RC.cheats.protectsVehicle(self);
    var otherSpared = !!(veh && RC.cheats && RC.cheats.protectsVehicle(veh.mesh));
    var set = impact >= SCUFF_IMPACT ? mountsOf(self) : panelsFor(self);
    if (RC.vehicleDamage && impact >= SCUFF_IMPACT) {
      var sx = cx - nx * CAR_RADIUS, sz = cz - nz * CAR_RADIUS;
      bent = RC.vehicleDamage.hit(self, { x: sx, y: groundHeight(sx, sz) + 0.6, z: sz },
        { x: nx, z: nz }, impact);
    }
    damagePanels(set, self, state.heading, state.speed, nx, nz, impact, cx, cz);
    var folded = !!(veh && veh.mesh) && damageOther(veh, nx, nz, vehImpact,
      cx - nx * CAR_RADIUS, cz - nz * CAR_RADIUS);
    var seed = Math.round(Math.abs(cx * 31 + cz * 17 + impact * 13) * 100);
    if ((impact >= SCUFF_IMPACT || vehImpact >= DENT_IMPACT) && dentMats.length) {
      var target = self === root ? exterior : self;
      /* a painted-on dent only where the skin could not fold */
      if (target && impact >= SCUFF_IMPACT && !bent && !spared) {
        /* Normally offset the ray to miss the plate. With the bumper gone
           and hood up, only a narrow strip between the lamps remains. */
        var h = surfacePoint(cx - nx * 3 - nz * 0.5, 0.55, cz - nz * 3 + nx * 0.5, nx, nz, target);
        var nose = false;
        if (set && set.hood && (set.hood.hangs || !set.hood.pivot.visible)) {
          var sinH = Math.sin(state.heading), cosH = Math.cos(state.heading);
          /* A glancing blow can hit the nose even when the wall normal
             points mostly sideways. Check the actual hit against the bumper. */
          nose = nx * sinH + nz * cosH >= Math.SQRT1_2 ||
            !!(h && target.worldToLocal(new THREE.Vector3(h.x, h.y, h.z)).z < -1.75);
          if (nose) h = surfacePoint(cx - sinH * 3, 0.63, cz - cosH * 3, sinH, cosH, target);
        }
        /* an open hole shows the damage: no dent on the seats or engine */
        if (h && !h.object.userData.noDent && !nearMissingWheel(self, h)) {
          addDecal(dents, DENT_MAX, dentMats, h.panel || (self === root && bodyTilt ? bodyTilt : self),
            h.x + h.nx * 0.02, h.y, h.z + h.nz * 0.02, h.nx, h.ny, h.nz,
            nose ? 0.16 : impact < DENT_IMPACT ? 0.28 : 0.9, seed, 'crashDent');
        }
      }
      /* painted and pressed marks only where its skin could not fold */
      if (veh && veh.mesh && !folded && vehImpact >= DENT_IMPACT && !otherSpared) {
        /* A rear contact follows the collision normal through the axle
           circle centre. The old half-metre plate offset missed corners. */
        var offset = rearSpeed == null ? 0.5 : 0;
        var ox = cx + nx * 3 - nz * offset, oz = cz + nz * 3 + nx * offset;
        var h2 = surfacePoint(ox, 0.55, oz, -nx, -nz, veh.mesh);
        var size = 0.9;
        if (h2 && rearSpeed != null && RC.traffic.dentRear) {
          var severity = clamp((rearSpeed - DENT_IMPACT) / 16, 0, 1);
          RC.traffic.dentRear(veh, h2, severity);
          h2 = surfacePoint(ox, 0.55, oz, -nx, -nz, veh.mesh);
          size = 0.35 + severity * 0.42;
        }
        if (h2 && !nearMissingWheel(veh.mesh, h2)) {
          var marks = veh.mesh.children.filter(function (o) { return o.name === 'crashDent'; });
          addDecal(marks, DENT_MAX, dentMats, veh.mesh,
            h2.x + h2.nx * 0.02, h2.y, h2.z + h2.nz * 0.02, h2.nx, h2.ny, h2.nz, size, seed + 1, 'crashDent');
        }
      }
    }
    if (impact >= MARK_IMPACT && impactMats.length && obj && obj.name &&
        !(RC.buildingDamage && RC.buildingDamage.covers(obj)) &&
        (BUILDING_NAMES[obj.name] || obj.name === 'barn' || obj.name === 'silo') &&
        root && root.parent) {
      var h3 = wallSpot(obj, cx, cz, nx, nz);
      if (h3) {
        addDecal(wallMarks, MARK_MAX, [impactMats[obj.name === 'cash-and-carry' ? 1 : 0]], root.parent,
          h3.x, h3.y, h3.z, h3.nx, h3.ny, h3.nz, h3.w, seed, 'wallMark', h3.w / 2);
      }
    }
    var wheelImpact = rearSpeed == null ? impact : rearSpeed;
    if (wheelImpact >= DETACH_IMPACT) {
      damageWheel(cx - nx * CAR_RADIUS, cz - nz * CAR_RADIUS, nx, nz, wheelImpact, veh, rearSpeed != null);
    }
  }

  /* A repair in the garage: this car loses its dents and gets its wheels
     and panels back. Those on the ground and marks on walls stay. */
  function repairVisuals(car) {
    function ofCar(o) {
      while (o && o !== car) o = o.parent;
      return !!o;
    }
    if (RC.vehicleDamage) RC.vehicleDamage.repair(car);
    car.children.slice().forEach(function (o) {
      if (o.name === 'crashDent') car.remove(o);
    });
    car.traverse(function (o) {
      if (!o.damageBase) return;
      o.geometry.dispose();
      o.geometry = o.damageBase;
      delete o.damageBase;
    });
    dents = dents.filter(function (d) {
      if (!ofCar(d)) return true;
      d.parent.remove(d);
      return false;
    });
    lostPivots = lostPivots.filter(function (w) {
      if (!ofCar(w)) return true;
      w.visible = true;
      return false;
    });
    closePanels(panelsFor(car));
    RC.models.wheelDamage.repair(car);
  }

  /* wall marks where near(position) says so (building-restoration.js) */
  function sweepMarks(near) {
    wallMarks = wallMarks.filter(function (mark) {
      if (!near(mark.position)) return true;
      if (mark.parent) mark.parent.remove(mark);
      return false;
    });
  }

  function clearDamageVisuals() {
    var i;
    for (i = 0; i < dents.length; i++) if (dents[i].parent) dents[i].parent.remove(dents[i]);
    dents.length = 0;
    for (i = 0; i < wallMarks.length; i++) {
      if (wallMarks[i].parent) wallMarks[i].parent.remove(wallMarks[i]);
    }
    wallMarks.length = 0;
    if (RC.vehicleDamage) RC.vehicleDamage.clear();
    for (i = 0; i < parts.length; i++) {
      if (RC.vehicleDamage) RC.vehicleDamage.drop(parts[i]);
      if (parts[i].mesh.parent) parts[i].mesh.parent.remove(parts[i].mesh);
    }
    parts.length = 0;
    for (i = 0; i < lostPivots.length; i++) lostPivots[i].visible = true;
    lostPivots.length = 0;
    RC.models.wheelDamage.clear();
    closePanels(panels);
    takenPanels.forEach(closePanels);
    takenPanels.clear();
  }

  function init(scene) {
    gearbox = RC.transmission.create();
    if (RC.data && RC.data.tuning && RC.data.tuning.car) {
      tuning = RC.data.tuning.car;
      api.maxSpeed = tuning.maxSpeed;
    }
    state.pos = new THREE.Vector3();

    root = new THREE.Group();
    root.name = 'player-car';

    bodyTilt = new THREE.Group();
    root.add(bodyTilt);
    exterior = new THREE.Group();
    exterior.name = 'car-exterior';
    bodyTilt.add(exterior);
    if (RC.models && RC.models.sedan) {
      var sedan = ownSedan = RC.models.sedan({ headlightPool: true });
      exterior.add(sedan);
      if (RC.carLod) RC.carLod.attachOwn(sedan, root);
      sedanSize = sedan.userData.size;
      /* The beams ride their own rig under the scene, not under root.
         Cockpit view hides the bodywork, and player.js hides root while
         he drives a foreign car (its update enforces root.visible from
         the camera mode every frame) - either way the beams must keep
         lighting the road ahead of whatever car he drives. syncLights
         mirrors root's position and heading onto the rig. */
      lightsRig = new THREE.Group();
      lightsRig.name = 'player-car-lights';
      scene.add(lightsRig);
      (sedan.userData.headlightSpots || []).forEach(function (spot) {
        lightsRig.attach(spot);
        lightsRig.attach(spot.target);
        shapeLowBeam(spot);
        spot.userData.mount = spot.position.clone();
      });
      if (sedan.userData.headlightPool) {
        lightsRig.attach(sedan.userData.headlightPool);
      }
      wheels = sedan.userData.wheels || [];
      /* Both lenses share a material. Keep the mesh because the packed
         sedan replaces its material when the paint texture arrives. */
      ownTails = sedan.userData.taillights || [];
      atWheel = { brakeLamps: ownTails };
      updateLights = sedan.userData.updateLights || null;
      signals = sedan.userData.signals || null;
      if (updateLights) updateLights();
    } else if (window.console) {
      console.error('RC.car: RC.models.sedan is not loaded');
    }

    interior = buildInterior();
    root.add(interior);

    scene.add(root);
    api.mesh = root;
    sync();
    syncLights();
    captureWheelRest();
    sedanRest = wheelRest;
    skidInit(scene);
    buildDamageAssets();
    fitCabin();         /* needs the panels, cut just above */

  }

  /* The wheels on the side he slides towards may meet a kerb. */
  function rollOver(dt, mesh, ay, load, hit) {
    var lead = latVel > 0 ? 1 : -1, sum = 0, n = 0;
    for (var i = 0; i < wheelRest.length; i++) {
      if (wheelRest[i].x * lead > 0) { sum += wheelH[i]; n++; }
    }
    var ground = n ? sum / n : 0;
    var rise = sideGround && sideGround.lead === lead ? ground - sideGround.h : 0;
    sideGround = { lead: lead, h: ground };
    var tip = RC.vehicleRoll.step(dt, { ay: ay, g: load / mass, latVel: latVel, hit: hit, rise: rise,
      lean: state.bodyRoll - terrainRoll, speed: Math.hypot(state.speed, latVel) });
    latVel *= tip.latKept;
    if (tip.landed > 1) {
      /* a braced shell and a caged cabin deform less in a rollover
       * (js/models/chassis-bracing.js) */
      var saved = RC.models.chassisBracing ? RC.models.chassisBracing.protection(mesh) : 1;
      crashDamage(mesh, tip.landed * 3 * saved);
      if (RC.audio && typeof RC.audio.crash === 'function') {
        RC.audio.crash(clamp(tip.landed / 4, 0.15, 1));
      }
    }
    state.bodyRoll -= tip.side * tip.angle;   /* the cockpit view rolls too */
    state.rollOver = tip;
  }

  function sync() {
    if (!root) return;
    root.position.copy(state.pos);
    root.rotation.order = 'YXZ';
    root.rotation.set(0, state.heading, 0);
  }

  /* The only way back onto its wheels short of gravity: asked for, by the
     T key or the button that shows while it lies still. */
  var recoverButton = null;
  function offerRecovery(lying) {
    if (!recoverButton) {
      if (!lying) return;
      recoverButton = document.createElement('button');
      recoverButton.type = 'button';
      recoverButton.id = 'btn-recover';
      recoverButton.textContent = 'Turn it back over \u00b7 T';
      recoverButton.style.cssText = 'position:fixed;left:50%;top:18%;transform:translateX(-50%);' +
        'z-index:20;padding:12px 20px;border:0;border-radius:10px;background:#1f6fd1;color:#fff;' +
        'font:bold 16px system-ui,sans-serif';
      recoverButton.addEventListener('click', function () { RC.vehicleRoll.recover(); });
      document.body.appendChild(recoverButton);
      /* on the press itself: a tap can end between two frames */
      window.addEventListener('keydown', function (e) {
        var codes = RC.data.inputMap.keys.recover;
        if (!recoverButton.hidden && codes.indexOf(e.code) !== -1) RC.vehicleRoll.recover();
      });
    }
    recoverButton.hidden = !lying;
  }

  /* The low beam of the driven car, painted in metres on the road: it
     widens and fades with the distance and has no edge. Nothing shines
     above the lamps, so the signal heads over the road stay dark and a
     dark lens never reads as lit. */
  var BEAM_ANGLE = 0.55;            /* rad, half its width */
  var BEAM_FADE = 34;               /* m over which it fades to a third */
  function shapeLowBeam(spot) {
    var h = spot.position.y, tan = Math.tan(BEAM_ANGLE);
    var W = 256, H = 512;
    var canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    var g = canvas.getContext('2d');
    var img = g.createImageData(W, H);
    for (var py = 0; py < H; py++) {
      var down = ((py + 0.5) / H * 2 - 1) * tan;
      var z = down > 0 ? h / down : Infinity;   /* where this row meets the road */
      for (var px = 0; px < W; px++) {
        var across = ((px + 0.5) / W * 2 - 1) * tan * z / (1.3 + 0.13 * z);
        var lit = down > 0 ?
          Math.exp(-z / BEAM_FADE - across * across) * Math.min(1, z / 7) : 0;
        var at = (py * W + px) * 4;
        img.data[at] = img.data[at + 1] = img.data[at + 2] = 255 * Math.pow(lit, 1 / 2.2);
        img.data[at + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    spot.map = new THREE.CanvasTexture(canvas);
    spot.map.colorSpace = THREE.SRGBColorSpace;
    spot.map.generateMipmaps = false;
    spot.map.minFilter = THREE.LinearFilter;
    spot.angle = BEAM_ANGLE;
    spot.distance = 130;
    /* Even all the way, and nothing past the distance: the picture alone
       fades the beam. The renderer keeps the limit only with a decay above
       zero; without it everything farther off would glow. */
    spot.decay = 0.01;
    spot.target.position.set(spot.position.x, h, spot.position.z - 18);
  }

  /* Mirror root's position and heading onto the lights rig, so the
     beams follow the driven car even while root itself is hidden
     (foreign car, chase view) or its bodywork is hidden (cockpit).
     The body suspension tilt is deliberately not mirrored: weight
     transfer lifts the nose under throttle and rolls the body in
     turns, and a tilting rig swings the cone's upper edge up into
     the signal heads. Real low beams keep a level cutoff, so the
     beams stay level with the chassis here.
     Rendered whenever root is rendered, and also while he drives a
     foreign car - on foot or parked, root's own visibility rules. */
  function syncLights() {
    if (!lightsRig || !root) return;
    lightsRig.position.copy(root.position);
    lightsRig.quaternion.copy(root.quaternion);
    var ps = RC.player && RC.player.state;
    var foreignDriven = !!(ps && ps.mode === 'driving' && ps.car &&
      ps.car.kind && ps.car.kind !== 'own');
    var drivenEntry = healthEntry(drivenRoot(), false);
    var drivenBurnt = drivenEntry && drivenEntry.state === 'burnt';
    /* Dark, not hidden: hiding it changes the number of lights, which
       rebuilds every shader and freezes the game. */
    var lit = root.visible || foreignDriven;
    lightsRig.children.forEach(function (o) {
      if (o.isSpotLight && o.userData.mount) {
        /* Move the emitter with its lens but keep the low beam level. */
        o.position.copy(o.userData.mount).applyQuaternion(bodyTilt.quaternion);
        o.target.position.copy(o.position);
        o.target.position.z -= 18;
      }
      if (o.isLight) return;
      /* Targets follow the rig; the pool also needs night and an unburnt car. */
      o.visible = lit && (!o.userData.headlightPool ||
        (o.userData.night && !drivenBurnt));
    });
    if (drivenBurnt || !lit) healthLightsOff(lightsRig);   /* after updateLights lit them */
    else if (RC.vehicleDamage) RC.vehicleDamage.beams(lightsRig, drivenRoot());
  }

  function reset(pos, heading) {
    /* Respawn (busted) and round starts (menu, intro, pause restart)
       reset health; a respawn also cleans the garage damage and its
       smoke so the car respawns clean. Enter, exit and park happen in
       the play state and never reset health. */
    var appSt = null;
    try {
      appSt = (RC.app && typeof RC.app.getState === 'function') ? RC.app.getState() : null;
    } catch (e) {}
    if (appSt === 'dead' || appSt === 'busted' || appSt === 'menu' || appSt === 'intro' || appSt === 'pause') {
      resetHealth(null);
      clearDamageVisuals();
      if ((appSt === 'dead' || appSt === 'busted') && RC.garage && typeof RC.garage.resetDamage === 'function') {
        RC.garage.resetDamage();
      }
    }
    state.pos.copy(pos);
    lastOdoPos = state.pos.clone();   /* teleport: re-sync, no fake distance */
    state.heading = heading || 0;
    state.speed = 0;
    state.rpm = IDLE_RPM;
    state.gear = 1;
    gearbox = RC.transmission.create();
    wheelSpeed = 0;
    if (RC.tuningEngine) RC.tuningEngine.reset();
    state.steer = 0;
    state.throttle = 0;
    state.slip = 0;
    state.wheelSlip = 0;
    state.grassFraction = 0;
    state.groundSpeed = 0;
    state.handbrake = false;
    state.contact = false;
    sideTurn = 0;
    if (appSt === 'dead' || appSt === 'busted' || appSt === 'menu' || appSt === 'intro' || appSt === 'pause') {
      RC.vehicleRoll.clear();
      offerRecovery(false);
      tyreCar = null;
    }
    resetTyres(root);
    groundGrass = false;
    sliding = false;
    skidClear();
    lastCrashReport = -1;
    fixedContacts.clear();
    if (hornDown) {
      hornDown = false;
      if (RC.audio && typeof RC.audio.horn === 'function') RC.audio.horn(false);
    }
    terrainRoll = 0;
    terrainPitch = 0;
    applyTerrain(0, true);
    for (var i = 0; i < wheels.length; i++) {
      wheels[i].rotation.y = 0;
      if (wheels[i].userData.spin) wheels[i].userData.spin.rotation.x = 0;
    }
    if (wheelSpin) wheelSpin.rotation.z = 0;
    if (driverPose) driverPose(1, false, false);
    if (updateLights) updateLights();
    if (gaugeUpdate) gaugeUpdate(state.speed, state.rpm, state.odometer, state.boost);
    if (fitted && fitted.gauges) fitted.gauges(state.speed, state.rpm, state.odometer, state.boost);
    sync();
    syncLights();
    updateShadow();
  }

  /* His own car carries its cockpit in its body; another's, which he sits
     in, is shown from inside by the set built round the eye. */
  function fitCabin() {
    if (!panels || !RC.fittedCabin) return;
    var model = panels.doorLeft && panels.doorLeft.pivot.parent;
    fitted = model ? RC.fittedCabin.fit(model) : null;
  }

  function setCockpitView(on) {
    cockpit = !!on;
    var own = !!fitted && drivenRoot() === root;
    if (exterior) exterior.visible = !cockpit || own;
    if (interior) interior.visible = cockpit && !own;
    if (fitted) RC.fittedCabin.view(fitted, cockpit && own);
    state.seatEye = own ? seatEye() : null;
  }

  /* where his eyes are, from the middle of the car on the road */
  function seatEye() {
    var a = RC.fittedCabin.anchors.eye, at = new THREE.Vector3(a.x, a.y, a.z);
    for (var node = fitted.group.parent; node && node !== root; node = node.parent) {
      node.updateMatrix();
      at.applyMatrix4(node === bodyTilt ? new THREE.Matrix4().makeTranslation(node.position.x, 0, node.position.z) : node.matrix);
    }
    return { x: at.x, y: at.y, z: at.z };
  }

  /* ---- car health: damage accumulates, fire at zero, then explosion ----
   * One registry keyed by the car's root Object3D, so own, parked,
   * standing, roadblock and traffic cars all share one rule. Damage
   * comes from gunshot hits (weapons.js calls damage) and from hard
   * collisions (the crash report below). A badly damaged car smokes. At
   * zero health it catches fire through RC.carFirefx: thick smoke, then
   * spreading flames, and after BURN_TIME seconds in all it explodes:
   * a burst plus a sound, and a burnt-out wreck that stays where it
   * stood. Traffic wrecks stay solid until the player is far away.
   * A player still in the vehicle dies at the wreck. */
  var healthEntries = [];   /* { root, health, state, burnT, fire, burnt, vehicle, smoke } */
  var crackleT = 0, warning = null;

  function drivenRoot() {
    var ps = RC.player && RC.player.state;
    if (ps && ps.car && ps.car.mesh) return ps.car.mesh;
    return root;
  }

  function healthEntry(root, create) {
    for (var i = 0; i < healthEntries.length; i++) {
      if (healthEntries[i].root === root) return healthEntries[i];
    }
    if (!create || !root) return null;
    var e = { root: root, health: HEALTH_MAX, state: 'ok', burnT: 0,
              fire: null, burnt: null, vehicle: null, smoke: null };
    var vs = (RC.traffic && RC.traffic.vehicles) || [];
    for (var j = 0; j < vs.length; j++) {
      if (vs[j] && vs[j].mesh === root) { e.vehicle = vs[j]; break; }
    }
    healthEntries.push(e);
    return e;
  }

  function healthOf(root) {
    var e = healthEntry(root, false);
    return e ? e.health : HEALTH_MAX;
  }

  function healthScene() {
    return (RC.core && RC.core.scene) || null;
  }

  function healthDistance(root) {
    var ps = RC.player && RC.player.state;
    var p = ps && ps.mode === 'foot' && ps.pos ? ps.pos : state.pos;
    if (!p || !root) return 0;
    var x = root.position ? root.position.x : 0;
    var z = root.position ? root.position.z : 0;
    if (typeof root.getWorldPosition === 'function') {
      var wp = root.getWorldPosition(new THREE.Vector3());
      x = wp.x;
      z = wp.z;
    }
    var dx = x - p.x, dz = z - p.z;
    return Math.sqrt(dx * dx + dz * dz);
  }

  function healthLightsOff(target) {
    if (!target || typeof target.traverse !== 'function') return;
    target.traverse(function (o) {
      /* dark, not hidden: a changed number of lights rebuilds every
         shader and freezes the game for over a second (see sedan.js) */
      if (o.isLight) o.intensity = 0;
      if (!o.isMesh || !o.material) return;
      var mats = Array.isArray(o.material) ? o.material : [o.material];
      for (var i = 0; i < mats.length; i++) {
        if (mats[i] && mats[i].emissive) mats[i].emissiveIntensity = 0;
      }
    });
  }

  /* a car-sized effect on e, or null where there are none to show */
  function fireEffect(e, options) {
    var fx = window.RC && RC.carFirefx;
    var scene = healthScene();
    if (!fx || typeof fx.ignite !== 'function' || !scene) return null;
    var h = fx.ignite(e.root, options);
    if (!h || !h.group) return null;
    scene.add(h.group);
    return h;
  }

  function stopSmoke(e) {
    if (e.smoke && RC.carFirefx && RC.carFirefx.remove) RC.carFirefx.remove(e.smoke);
    e.smoke = null;
  }

  function startBurn(e) {
    e.state = 'burning';
    e.burnT = BURN_TIME;
    if (e.vehicle) e.vehicle.burning = true;
    stopSmoke(e);
    e.fire = fireEffect(e, { size: 2, spread: 0 });
  }

  /* at: where it struck; blast: an explosion at `at`, set off from `from` */
  function damageHealth(root, amount, chain, at, blast, from) {
    /* another player's car: its own machine says when it breaks */
    if (!(amount > 0) || !root || root.userData.lanGhost) return;
    if (RC.cheats && RC.cheats.protectsVehicle(root)) return;
    /* armour takes its own share, and shows where it was struck */
    if (root.userData.plate) amount = root.userData.plate(amount, at, blast, from);
    if (!(amount > 0)) return;
    var e = healthEntry(root, true);
    if (!e || e.state !== 'ok') return;   /* burning and burnt cars take no more */
    e.health = Math.max(0, e.health - amount);
    if (e.health <= 0) {
      e.chain = chain || null;      /* who set it off, if a blast did */
      startBurn(e);
    } else if (e.health <= SMOKING_AT && !e.smoke) {
      e.smoke = fireEffect(e, { size: 2, spread: 0, thin: true });
    }
  }

  /* The registry covers cars already damaged; weapon tagging adds the
     untouched parked, standing, roadblock and traffic roots. */
  function healthRoots() {
    var roots = healthEntries.map(function (e) { return e.root; });
    var scene = healthScene();
    if (scene) {
      scene.traverse(function (o) {
        if (o.userData && o.userData.weaponTarget === 'car' && roots.indexOf(o) < 0) roots.push(o);
      });
    }
    return roots;
  }

  /* An explosion at (x, z) reaching outer m of its radius: the cars that
     sees() lets it reach are hurt and shoved. chain: whose blast it is. */
  function blast(at, radius, outer, damage, push, source, chain, sees) {
    var x = at.x, z = at.z;
    /* a car's middle, wherever it stands */
    function middle(p) { return { x: p.x, y: groundHeight(p.x, p.z) + 0.8, z: p.z }; }
    var targets = healthRoots().filter(function (target) { return target !== source; });
    for (var j = 0; j < targets.length; j++) {
      var target = targets[j];
      if (!target.parent) continue;
      var p = typeof target.getWorldPosition === 'function' ?
        target.getWorldPosition(new THREE.Vector3()) : target.position;
      if (!p) continue;
      var m = middle(p);
      if (!sees(m)) continue;
      /* a long tank is struck at its side, not at its middle */
      var spot = target.userData.near ? target.userData.near(at) : m;
      var distance = Math.hypot(spot.x - x, spot.y - at.y, spot.z - z);
      if (distance < radius) {
        damageHealth(target, damage * (1 - distance / radius), chain, at, true,
          source && source.position);
      }
    }
    function thrown(px, pz) {
      var m = middle({ x: px, z: pz }), len = Math.hypot(px - x, pz - z) || 1;
      var d = Math.hypot(px - x, m.y - at.y, pz - z);
      if (d >= radius * 1.5 || !sees(m)) return null;
      var f = push * (1 - d / (radius * 1.5));
      return { vx: (px - x) / len * f, vz: (pz - z) / len * f, yaw: (Math.random() - 0.5) * f * 0.3 };
    }
    /* the others as after a crash: they slide, and brakes hold a light push */
    roster.forEach(function (v) {
      if (v.mesh === source || !v.mesh.parent || (v.dead && !v.wreck)) return;
      var t = thrown(v.x, v.z);
      if (!t) return;
      var b = vehicleBody(v);
      b.vx += t.vx; b.vz += t.vz; b.yawRate += t.yaw;
      if (!holds(v, b, 1 / 60)) setSkid(v, b);
    });
    var own = isDriving() && drivenRoot() !== source && thrown(state.pos.x, state.pos.z);
    if (own) {
      var sinH = Math.sin(state.heading), cosH = Math.cos(state.heading);
      state.speed += -own.vx * sinH - own.vz * cosH;
      latVel += own.vx * cosH - own.vz * sinH;
      turning += own.yaw;
    }
  }

  /* The car is done for: its rider is seen to and its driver's AI retired.
     Returns where it stands. */
  function destroy(e, cause) {
    var ps = RC.player && RC.player.state;
    var occupied = ps && ps.car && ps.car.mesh === e.root &&
      (ps.mode === 'driving' || ps.mode === 'passenger' || ps.mode === 'tank' || ps.mode === 'bail');
    var position = e.root.getWorldPosition(new THREE.Vector3());
    e.state = 'burnt';
    window.dispatchEvent(new CustomEvent('rc:vehicle-destroyed', {
      detail: { mesh: e.root, position: position.clone(), cause: cause }
    }));
    if (occupied) {
      state.speed = 0;
      ps.heading = state.heading;
      RC.camera.setMode('chase');
      e.root.visible = true;
      RC.vehicleEntry.cancel();
      if (RC.cheats && RC.cheats.invincible) {
        var clear = RC.cheats.escape(position, state.heading, halfLength(e.root) + 1);
        if (RC.arrest.active) RC.arrest.clear();
        RC.player.exit(1, null, clear);
        RC.audio.engine(0);
      } else RC.app.die(position);
      RC.audio.horn(false);
      RC.audio.siren();
    }
    var fx = window.RC && RC.carFirefx;
    if (e.fire && fx && typeof fx.remove === 'function') { fx.remove(e.fire); e.fire = null; }
    stopSmoke(e);
    if (e.vehicle) {
      /* retire the AI but keep its mesh as a solid wreck */
      if (RC.traffic && typeof RC.traffic.removeVehicle === 'function') {
        RC.traffic.removeVehicle(e.vehicle, true);
      }
      e.vehicle = null;
    }
    return position;
  }

  function charLook(e, options) {
    var fx = window.RC && RC.carFirefx;
    var scene = healthScene();
    /* The driver's view of every car shows this car's interior: keep it
       out of the charring, or the next car he takes is black inside. */
    var keepInside = e.root === root && interior;
    if (keepInside) root.remove(interior);
    if (fx && typeof fx.burnt === 'function' && scene) {
      e.burnt = fx.burnt(e.root, options);
      if (e.burnt && e.burnt.group) scene.add(e.burnt.group);
      else e.burnt = null;
    }
    healthLightsOff(e.root);
    if (keepInside) root.add(interior);
    if (e.root === root && lightsRig) healthLightsOff(lightsRig);
  }

  function explodeEntry(e) {
    var position = destroy(e, 'explosion');
    var fx = window.RC && RC.carFirefx;
    var scene = healthScene();
    if (fx && typeof fx.explode === 'function' && scene) {
      var burst = fx.explode(e.root);
      if (burst && burst.group) scene.add(burst.group);
    }
    if (RC.audio && typeof RC.audio.explosion === 'function') {
      RC.audio.explosion(healthDistance(e.root));
    }
    charLook(e);
    if (RC.blast) {
      RC.blast.detonate(position,
        { kind: 'car', source: e.root, chain: e.chain });
      e.chain = null;
    }
  }

  /* A wreck at once, with no burn and no blast of its own, that slides on
     from the speed it had. False where nothing happens to it: another's car,
     a protected one or a wreck already. dress() gives it the charred look. */
  function wreckHealth(root) {
    if (root.userData.lanGhost || RC.cheats && RC.cheats.protectsVehicle(root)) return false;
    var e = healthEntry(root, true);
    if (e.state === 'burnt') return false;
    var v = e.vehicle, body = v && v.speed ? vehicleBody(v) : null;
    e.health = 0;
    destroy(e, 'warhead');
    if (body) setSkid(v, body);
    return true;
  }

  function dressHealth(root, options) {
    var e = healthEntry(root, false);
    if (e && e.state === 'burnt' && !e.burnt) charLook(e, options);
  }

  function updateHealth(dt) {
    var fx = window.RC && RC.carFirefx;
    for (var i = healthEntries.length - 1; i >= 0; i--) {
      var e = healthEntries[i];
      if (e.root !== root && !e.root.parent) {
        /* a removed mesh must not boom or leave its effect behind */
        if (e.fire && fx && typeof fx.remove === 'function') fx.remove(e.fire);
        if (e.burnt && fx && typeof fx.remove === 'function') fx.remove(e.burnt);
        stopSmoke(e);
        healthEntries.splice(i, 1);
        continue;
      }
      if (e.state === 'burning') {
        /* protected, a fire burns on but comes no closer to the blast */
        if (!(RC.cheats && RC.cheats.protectsVehicle(e.root))) e.burnT -= dt;
        if (e.burnT > 0) {
          if (e.fire) e.fire.spread = flameSpread(e.burnT);
          continue;
        }
        explodeEntry(e);
      }
    }
    warnOfFire(dt);
  }

  function flameSpread(burnT) {
    var alight = BURN_TIME - SMOKE_TIME - burnT;
    return alight <= 0 ? 0 : Math.min(1, 0.2 + 0.8 * alight / SPREAD_TIME);
  }

  /* The words for him: in the car or beside it. They are no effect, so no
     setting takes them away, and no view hides them. */
  function warnOfFire(dt) {
    var ps = RC.player && RC.player.state;
    var playing = ps && RC.app && RC.app.getState && RC.app.getState() === 'play';
    var inCar = playing && (ps.mode === 'driving' || ps.mode === 'passenger' || ps.mode === 'tank');
    var own = inCar ? healthEntry(drivenRoot(), false) : null;
    var text = '', urgent = false, nearest = null, far = Infinity;
    healthEntries.forEach(function (e) {
      if (e.state !== 'burning') return;
      var d = healthDistance(e.root);
      if (d < far) { far = d; nearest = e; }
    });
    if (own && own.state === 'burning') {
      var touch = document.body && document.body.classList.contains('touch-ui');
      var name = ps.mode === 'tank' ? 'TANK' : 'CAR';
      text = (own.fire && own.fire.spread ? name + ' ON FIRE' : 'SMOKE — THE ' + name + ' IS CATCHING FIRE') +
        ' · GET OUT (' + (touch ? 'Exit' : 'F') + ')';
      urgent = true;
    } else if (playing && !inCar && far < NEAR_FIRE) {
      text = 'GET CLEAR — IT WILL EXPLODE';
      urgent = true;
    } else if (own && own.state === 'ok' && own.health <= SMOKING_AT) {
      text = 'Engine smoking — badly damaged';
    }
    showWarning(text, urgent);
    crackleT -= dt;
    if (crackleT > 0 || !playing || !nearest || !(nearest.fire && nearest.fire.spread)) return;
    crackleT = (0.05 + Math.random() * 0.25) / nearest.fire.spread;
    if (RC.audio && RC.audio.crackle) RC.audio.crackle(far);
  }

  function showWarning(text, urgent) {
    if (!warning) {
      if (!text || typeof document === 'undefined' || !document.body) return;
      warning = document.createElement('div');
      warning.id = 'car-fire-warning';
      warning.setAttribute('role', 'alert');
      warning.style.cssText = 'position:fixed;left:50%;top:24%;transform:translateX(-50%);' +
        'z-index:12;pointer-events:none;box-sizing:border-box;width:max-content;max-width:62vw;' +
        'padding:8px 14px;border-radius:10px;text-align:center;font:800 17px/1.25 system-ui,sans-serif;color:#fff';
      document.body.appendChild(warning);
    }
    if (warning.textContent !== text) warning.textContent = text;
    /* lower on an upright phone, under the speedometer and ammo */
    var tall = window.innerHeight > window.innerWidth;
    warning.style.top = tall ? '34%' : '24%';
    warning.style.maxWidth = tall ? '66vw' : '62vw';
    warning.style.display = text ? 'block' : 'none';
    warning.style.background = urgent ? 'rgba(185,28,12,0.94)' : 'rgba(10,16,24,0.82)';
  }

  /* A car that burnt out on a LAN host's machine: black and smouldering here,
     with no explosion of its own. */
  function charHealth(root) {
    var e = healthEntry(root, true);
    if (!e || e.state === 'burnt') return;
    e.health = 0;
    e.state = 'burnt';
    charLook(e);
  }

  function resetHealth(onlyRoot) {
    var fx = window.RC && RC.carFirefx;
    if (!onlyRoot && fx && typeof fx.clear === 'function') fx.clear();
    if (onlyRoot) repairVisuals(onlyRoot);
    for (var i = healthEntries.length - 1; i >= 0; i--) {
      var e = healthEntries[i];
      if (onlyRoot && e.root !== onlyRoot) continue;
      if (e.fire && fx && typeof fx.remove === 'function') fx.remove(e.fire);
      if (e.burnt && fx && typeof fx.remove === 'function') fx.remove(e.burnt);
      stopSmoke(e);
      e.fire = null;
      e.burnt = null;
      e.health = HEALTH_MAX;
      e.state = 'ok';
      e.burnT = 0;
      if (e.vehicle) e.vehicle.burning = false;
      if (!onlyRoot && e.root !== root && !e.root.parent) healthEntries.splice(i, 1);
      if (onlyRoot) return;
    }
    if (!onlyRoot) showWarning('', false);
  }

  /* How knocked about a car is, small enough to send to a friend: its
     health, wheels, mounted panels and skin. null while sound, undefined
     while it burns or has burnt. */
  function conditionOf(mesh) {
    var e = healthEntry(mesh, false);
    if (e && e.state !== 'ok') return undefined;
    var out = {};
    if (e && e.health < HEALTH_MAX) out.health = Math.round(e.health * 10) / 10;
    var tyres = RC.models.wheelDamage.of(mesh);
    if (tyres) out.wheels = tyres;
    var set = panelsFor(mesh), hurt = false;
    var panelStates = Object.keys(PANELS).map(function (name) {
      var p = set && set[name];
      var how = !p ? 0 : !p.pivot.visible ? GONE : p.hangs ? HANGS : 0;
      hurt = hurt || how > 0;
      return how;
    });
    if (hurt) out.panels = panelStates;
    var skin = RC.vehicleDamage && RC.vehicleDamage.of(mesh);
    if (skin) out.skin = skin;
    return Object.keys(out).length ? out : null;
  }

  function isCondition(c) {
    function numbers(a, n) { return Array.isArray(a) && a.length === n && a.every(Number.isFinite); }
    function rows(a, n, most) {
      return Array.isArray(a) && a.length <= most && a.every(function (r) { return numbers(r, n); });
    }
    var s = c && c.skin;
    return !!c && (c.health === undefined || Number.isFinite(c.health) && c.health >= 0) &&
      (c.wheels === undefined || rows(c.wheels, 3, 8)) &&
      (c.panels === undefined || numbers(c.panels, Object.keys(PANELS).length)) &&
      (s === undefined || rows(s.folds, 7, 64) && rows(s.panes, 6, 16) && Number.isFinite(s.drag) &&
        Array.isArray(s.lamps) && s.lamps.length <= 4);
  }

  /* Makes a car as conditionOf() told of another: repaired, then damaged,
     with nothing flying off and no bang. */
  function restoreCondition(mesh, c) {
    resetHealth(mesh);
    if (!c) return;
    var e = healthEntry(mesh, true);
    if (c.health !== undefined) e.health = c.health;
    if (e.health <= SMOKING_AT) e.smoke = fireEffect(e, { size: 2, spread: 0, thin: true });
    if (c.wheels) {
      var rig = wheelRig(mesh);
      RC.models.wheelDamage.restore(rig, c.wheels);
      if (mesh !== drivenRoot()) RC.models.wheelDamage.pose(rig);
      c.wheels.forEach(function (w, i) {
        var node = w[2] && rig.wheels[i] && rig.wheels[i].node;
        if (!node) return;
        node.visible = false;
        lostPivots.push(node);
      });
    }
    /* the panels are cut first: the skin folds across them too */
    var set = (c.panels || c.skin) && mountsOf(mesh);
    if (c.skin && RC.vehicleDamage) RC.vehicleDamage.restore(mesh, c.skin);
    if (!set || !c.panels) return;
    Object.keys(PANELS).forEach(function (name, i) {
      var p = set[name];
      if (!p) return;
      if (c.panels[i] === HANGS) {
        p.hangs = true;
        p.work = MOUNT_LOOSE;
      } else if (c.panels[i] === GONE) {
        p.pivot.visible = false;
        lostPivots.push(p.pivot);
      }
    });
  }

  /* written on a change only: a wreck's dark lamps stay dark */
  function lightBrakes(on) {
    if (atWheel.braking === on || !RC.traffic) return;
    atWheel.braking = on;
    RC.traffic.lightBrakes(atWheel, on);
  }

  /* Keep pressure, wheel speeds and steering with the driven vehicle.
     Road cars carry their wheel pivots under a single sprung model. */
  function resetTyres(mesh) {
    var left = tyreCar;
    tyres.reset();
    state.grassFraction = 0;
    brakeHeld = reversing = shunted = false;
    stopHeld = 0;
    turning = latVel = wheelAngle = 0;
    if (chassis) {
      chassis.rotation.set(0, 0, 0);
      wheelRest.forEach(function (w) { w.node.position.y = w.restY; });
    }
    chassis = null;
    tyreCar = mesh;
    /* off on the car he leaves, and on the next one whatever traffic left lit */
    if (atWheel.braking) lightBrakes(false);
    atWheel = !mesh || mesh === root ? { brakeLamps: ownTails } : { mesh: mesh };
    lightBrakes(false);
    /* the one he leaves stays the way it is damaged */
    if (left && left !== mesh && RC.models.wheelDamage.effects(left)) {
      RC.models.wheelDamage.pose(wheelRig(left));
    }
    var size = !mesh || mesh === root ? sedanSize : mesh.userData.size;
    var list4 = !mesh || mesh === root ? sedanRest : mesh.userData.wheels || [];
    /* two wheels lean, they do not tip */
    canTip = !!size && list4.length >= 4;
    RC.vehicleRoll.reset(canTip ? { height: size.height, halfTrack:
      Math.max.apply(null, list4.map(function (w) {
        return Math.abs(w.x !== undefined ? w.x : w.position.x);
      })) || size.x * 0.42 } : null, mesh || root);
    sideGround = null;
    wheelRest = sedanRest;
    if (!mesh || mesh === root) {
      mass = physics.vehicle.massKg;
      wheelbase = physics.vehicle.wheelbaseM;
      tyreRadius = wheelRest[0] && wheelRest[0].r || 0.33;
      if (root) root.userData.tyreRadius = tyreRadius;   /* for the workshop */
      return;
    }
    mass = RC.vehicleImpact.massOf(mesh);
    var list = mesh.userData.wheels || [];
    tyreRadius = RC.transmission.wheelRadius(mesh);
    wheelbase = physics.vehicle.wheelbaseM;
    if (list.length >= 2) {
      var zs = list.map(function (w) { return w.position.z; });
      wheelbase = Math.max.apply(null, zs) - Math.min.apply(null, zs) || wheelbase;
    }
    if (list.length === 4 && list[0].parent.userData.paint) {
      chassis = list[0].parent;
      var hurt = mesh.userData.wheelDamage;
      wheelRest = list.map(function (w, i) {
        return { x: w.position.x, z: w.position.z, node: w, restY: hurt ? hurt.wheels[i].restY : w.position.y,
          r: tyreRadius };
      });
    }
  }

  /* metal off a bare hub that is dragged along */
  var scraped = 0;
  function scrape(dt, hurt) {
    scraped -= dt;
    if (!hurt || !hurt.lost.length || Math.abs(state.speed) < 2.5 || scraped > 0 || !RC.impactDebris) return;
    scraped = 0.22;
    var sin = Math.sin(state.heading), cos = Math.cos(state.heading);
    hurt.lost.forEach(function (w) {
      var x = state.pos.x + w.x * cos + w.z * sin, z = state.pos.z - w.x * sin + w.z * cos;
      RC.impactDebris.emit('metal', { x: x, y: groundHeight(x, z) + 0.05, z: z },
        { x: sin, y: 0.3, z: cos }, 4);
    });
  }

  function update(dt, input) {
    if (!root || !state.pos) return;
    var steer = clamp(input.steer || 0, -1, 1);
    var throttle = input.throttle ? 1 : 0;
    var brake = input.brake ? 1 : 0;
    state.steer = steer;
    state.throttle = throttle;
    var hitLast = state.contact;
    state.contact = false;

    /* Controls core.js input.state() does not produce are polled from
       the raw key map, and only while actually driving: in end-of-round
       states the car must not honk or take a handbrake. */
    var appState = (RC.app && typeof RC.app.getState === 'function') ? RC.app.getState() : 'play';
    var driving = appState === 'play';
    var handbrake = driving && keyDown('handbrake');
    state.handbrake = handbrake;
    /* a press that worked the siren does not honk (input.js) */
    if (!keyDown('horn')) RC.hornTaken = false;
    var hornNow = driving && !RC.hornTaken && keyDown('horn');
    if (hornNow !== hornDown) {
      hornDown = hornNow;
      if (RC.audio && typeof RC.audio.horn === 'function') RC.audio.horn(hornDown);
    }

    var mesh = drivenRoot();
    /* the tyres and suspension fitted to it (js/tuning-chassis.js) */
    chassisTune = RC.tuningChassis ? RC.tuningChassis.forCar(mesh === root ? 'own' :
      RC.tuningParts.current()) : null;
    /* the bracing and cage his tune carries, as geometry on the car
     * (js/models/chassis-bracing.js, js/parts/cage.js) */
    if (RC.models.chassisBracing && RC.tuningParts) {
      RC.models.chassisBracing.sync(mesh, mesh === root ? 'own' : RC.tuningParts.current());
    }
    /* the camber of his alignment, on the wheels (js/parts/alignment.js) */
    if (RC.alignment && RC.tuningParts) {
      RC.alignment.show(mesh === root ? ownSedan : mesh,
        mesh === root ? 'own' : RC.tuningParts.current());
    }
    if (mesh !== tyreCar) {
      resetTyres(mesh);
      applyTerrain(0, true);
    }
    var v = state.speed;

    /* the road audio reads the surface and the share of tyres on grass
       (js/sounds/road-audio.js) */
    state.surface = surfaceAt(state.pos);
    groundGrass = state.surface === 'grass';

    var car = physics.vehicle;
    /* Garage tiers and the motorbike change the shared tuning in place.
       Keep their relative gains over the stock sedan at each speed. */
    var low = tuning.steerLowSpeed / DEFAULTS.steerLowSpeed;
    var high = tuning.steerHighSpeed / DEFAULTS.steerHighSpeed;
    var handling = low + (high - low) * clamp(Math.abs(v) / tuning.maxSpeed, 0, 1);
    /* a compact, a sedan, a sports car and a van each drive their own way */
    var kind = RC.vehicleHandling.of(mesh === root ? null : mesh);
    var topSpeed = tuning.maxSpeed * kind.top;
    var tune = chassisTune;
    var ground = underTyres(dt, tune);
    var mu = (ground.frontMu + ground.rearMu) / 2 * handling * kind.grip;
    state.grassFraction = ground.grassFraction;
    pedalIn = throttle ? Math.min(1, pedalIn + dt / (kind.lag || dt || 1)) : 0;
    /* Down/S and the touch pedal share a latch. Pressed at rest it backs
       at once; held after braking to a stop, after a short pause. A crash
       during the press keeps the brakes on until it is pressed again. */
    var still = Math.hypot(v, latVel) < 0.05;
    /* the way it is already rolling, by signed longitudinal speed with a
       small rest tolerance: -1 backing, 1 going forward, 0 at rest */
    var rolling = Math.abs(v) < 0.05 ? 0 : v < 0 ? -1 : 1;
    if (!brake || throttle || handbrake) {
      reversing = shunted = false;
      stopHeld = 0;
    } else if (rolling < 0 && !shunted && !(brakeHeld && hitLast)) {
      /* already backing: the press powers reverse at once, fresh or held,
         unless a crash during it threw the car back */
      reversing = true;
      stopHeld = 0;
    } else if (!brakeHeld) reversing = still;
    else if (!reversing) {
      shunted = shunted || hitLast;
      stopHeld = still && !shunted ? stopHeld + dt : 0;
      reversing = stopHeld >= REVERSE_PAUSE;
    }
    brakeHeld = brake;
    var back = REVERSE.find(function (r) { return mass <= r[0]; });
    /* opposing input brakes explicitly, in either direction, before power */
    var braking = brake && !reversing || throttle && rolling < 0;
    /* Heavier vehicles have larger brakes and engines, but less force
       per kg. The bike already supplies its own acceleration curve. */
    var scale = Math.pow(Math.min(1, car.massKg / mass), 0.25);
    /* fitted engine and turbo parts, by the revs (js/tuning-engine.js);
       stepped every frame so boost falls away off the throttle too */
    /* the gearbox of this vehicle (js/transmission.js) */
    var tuneId = RC.tuningParts ? (mesh === root ? 'own' : RC.tuningParts.current()) : null;
    var tuneParts = tuneId ? RC.tuningParts.fitted(tuneId) : {};
    var boxId = tuneParts.transmission;
    var box = RC.transmission.of(mesh === root ? null : mesh, boxId,
      boxId && RC.tuningParts.gearing(tuneId, boxId), tuneParts);
    var shifted = RC.transmission.step(gearbox, box, dt,
      { road: v, wheel: wheelSpeed, radius: tyreRadius, reverse: reversing || v < -0.2,
        throttle: braking || handbrake ? 0 : pedalIn });
    state.gear = gearbox.gear;
    state.rpm = gearbox.rpm;
    state.cvt = !!box.cvt;      /* the dash says D, there is no gear to count */
    state.driveline = { ratio: RC.transmission.ratio(gearbox, box), final: box.final,
      radius: tyreRadius, cvt: state.cvt, race: !!box.race, shiftTime: box.shiftTime };   /* for its sound */
    var tuned = RC.tuningEngine ? RC.tuningEngine.step(dt, state.rpm,
      braking || handbrake ? 0 : pedalIn, state.gear, box.shiftTime, Math.abs(state.speed)) : 1;
    /* for the cabin's boost dial: nothing where no turbo is fitted */
    var engine = RC.tuningEngine && RC.tuningEngine.state;
    state.boost = engine && engine.turbo ? engine.bar : null;
    var drive = 0;
    if (!braking && !handbrake) {
      if (throttle) {
        /* a truck's engine is worked out from its own torque and mass */
        var pull = box.accel ? box.accel(gearbox.rpm, box, gearbox.gear,
            RC.transmission.rpm(box, gearbox.gear, wheelSpeed, tyreRadius), tyreRadius, mass) :
          interpolate(tuning.accelCurve, Math.max(0, v)) * scale * kind.accel;
        drive = pull * pedalIn * tuned * shifted;
      }
      else if (reversing) drive = -back[1];
    }
    /* weight fitted parts add: the same engine and brakes have it to move */
    var load = RC.tuningMass ? RC.tuningMass.forCar(tuneId, { kg: mass }) :
      { kg: mass, added: 0, swing: 0, turnIn: 1 };
    drive *= mass / load.kg;
    if (mesh && mesh.userData) mesh.userData.addedKg = load.added;
    /* the visible body work of a fitted lightening stage, on the road too */
    if (mesh && RC.models && RC.models.lightweightBody) {
      RC.models.lightweightBody.sync(mesh, tuneId);
    }

    var absV = Math.abs(v), rack = physics.steering;
    /* Led by its unsteered end a car turns ever sharper with speed, so
       the lock comes off early in reverse. Parking speed keeps it all. */
    var lockV = v < 0 ? absV + 0.5 * Math.max(0, absV - 3) : absV;
    /* a driver is gentler with the wheel on a slippery road, at speed */
    var gentle = 1 - (1 - ground.slick) * 0.5 * clamp(absV / 15, 0, 1);
    /* how far the wheel turns is the rack's: the ground underneath has no
       say in it, only in what the tyres then do */
    var target = steer * Math.min(rack.maxAngleDeg,
      handling * kind.steer * (tune ? tune.grip : 1) * gentle * interpolate(rack.angleBySpeed, lockV));
    /* Unwind promptly on release or reversal. At highway speeds keep
       enough travel time for a tap to give only a fraction of lock. */
    var rate = rack.maxRateDegPerSec * handling * kind.rate;
    rate *= 1 + 0.6 * clamp(1 - absV / 24, 0, 1);
    if (target * wheelAngle < 0 || Math.abs(target) < Math.abs(wheelAngle)) rate *= 1.9;
    var step = rate * dt;
    wheelAngle += clamp(target - wheelAngle, -step, step);
    var steerVis = wheelAngle * DEG;
    /* Steer is positive right, yaw positive left. The solver returns
       velocity already expressed in the final body axes. */
    var hurt = RC.models.wheelDamage.effects(mesh);
    /* up on two wheels the engine is cut; on its side no tyre touches */
    var tipped = canTip ? RC.vehicleRoll.state.angle : 0;
    if (tipped > 0.05) drive = 0;
    var onSide = tipped > 0.8;
    if (onSide) {
      mu = 0.001;
      handbrake = false;
      var slow = Math.max(0, 1 - 6 * dt / (Math.hypot(v, latVel) || 1));
      v *= slow;
      latVel *= slow;
    }
    var motion = tyres.step(dt, {
      driven: kind.driven, trackM: 2 * WHEEL_TRACK,
      diff: RC.differential && RC.differential.forCar(tuneId),
      sides: onSide ? null : kind.driven === 'front' ? ground.frontSides : ground.rearSides,
      speed: v, lateral: latVel, yawRate: turning,
      steer: hurt ? steerVis * hurt.steer + hurt.pull : steerVis,
      drive: hurt ? drive * hurt.drive : drive, brake: braking, handbrake: handbrake, mu: mu,
      grass: ground.grassFraction,
      frontMu: (onSide ? mu : ground.frontMu * handling * kind.grip) * (hurt ? hurt.muFront : 1),
      rearMu: (onSide ? mu : ground.rearMu * handling * kind.grip) * (hurt ? hurt.muRear : 1),
      massKg: load.kg, frontShare: load.front, wheelbaseM: wheelbase, radiusM: tyreRadius,
      /* never below the ground speed: the road may always turn a wheel */
      rimMax: Math.max(Math.abs(v), RC.transmission.reach(box, gearbox, dt, tyreRadius)),
      frontBias: clamp(kind.bias + (tune ? tune.biasShift : 0), 0.55, 0.9),
      drag: kind.drag, recovery: kind.recovery, cgHeightM: kind.cg,
      yawInertia: (mass * 0.23 + load.swing) * wheelbase * wheelbase * kind.turnIn *
        load.turnIn * (tune ? tune.turnIn : 1),
      stiffness: tune ? tune.stiffness : 1,
      setup: tune && tune.setup,
      brakeScale: mass / car.massKg * scale * tuning.brakeDecel / DEFAULTS.brakeDecel * ground.tyreGrip *
        (hurt ? hurt.brake : 1),
      fade: tune ? tune.fade : 1
    });
    if (hurt) {
      var resist = RC.models.wheelDamage.resistance(hurt, motion.speed,
        motion.front.loadN, motion.rear.loadN);
      motion.speed -= Math.sign(motion.speed) * Math.min(Math.abs(motion.speed), resist * dt);
    }
    var yaw = motion.yaw;
    turning = motion.yawRate;
    latVel = motion.lateral;
    /* The reverse limiter belongs to the gearbox. It must not erase
       momentum when a hit spins the car backwards at road speed. */
    v = state.speed = clamp(motion.speed, reversing ? -back[2] : -topSpeed, topSpeed);
    var sinH = Math.sin(state.heading + yaw), cosH = Math.cos(state.heading + yaw);
    sliding = Math.abs(motion.rear.slipAngle) > 0.15 || Math.abs(motion.rear.slip) > 0.25;

    /* Sweep translation and rotation together. Grip above was computed
       in the final axes, so carry that world velocity through each turn. */
    if (!obstacles) buildObstacles();
    collectRoster(dt);
    if (RC.aircraftContact) RC.aircraftContact.others(dt);
    var shape = shapeOf(mesh);
    var me = RC.vehicleImpact.body(shape, state.pos.x, state.pos.z, state.heading, 0, 0, turning);
    var radius = Math.hypot(me.hx, me.hz);
    var frameDist = Math.hypot(v, latVel) * dt;
    var solids = obstacles && nearbySolids(radius + frameDist + 1);
    /* The ambulance's steel step is narrower than the box and extends
       past half the measured length (road-cars.js). Keep the nose as is. */
    if (solids && solids.length && mesh && mesh.name === 'ambulance') {
      me.rearStep = { hx: 0.98, hz: 0.11, vx: 0, vz: 0 };
    }
    var contacts = new Set();
    var sweep = solids && solids.length;
    var steps = Math.max(1, Math.ceil(sweep ?
      (frameDist + radius * Math.abs(yaw)) / SUBSTEP_MAX_DIST : frameDist / 0.6));
    var sdt = dt / steps;
    /* Capture velocity just after tyre forces, before any contacts.
       Differencing in world space counts every impulse once, even if
       successive contacts rotate the car during the sweep. */
    var beforeX = -sinH * v + cosH * latVel;
    var beforeZ = -cosH * v - sinH * latVel;
    /* Sweep the integrated angle, plus only the change of spin from
       contacts during the remaining fraction of this frame. */
    if (!sweep) state.heading += yaw;
    for (var s = 0; s < steps; s++) {
      var vx = -sinH * v + cosH * latVel;
      var vz = -cosH * v - sinH * latVel;
      if (sweep) {
        state.heading += yaw / steps + (turning - motion.yawRate) * sdt;
        sinH = Math.sin(state.heading);
        cosH = Math.cos(state.heading);
        state.speed = -sinH * vx - cosH * vz;
        latVel = cosH * vx - sinH * vz;
      }
      state.pos.x += vx * sdt;
      state.pos.z += vz * sdt;
      if (obstacles) {
        resolveVehicles(dt);
        if (sweep) resolveFixed(me, solids, contacts, sdt);
        if (RC.vehicleBreach) {
          me.x = state.pos.x;
          me.z = state.pos.z;
          me.heading = state.heading;
          me.vx = -sinH * state.speed + cosH * latVel;
          me.vz = -cosH * state.speed - sinH * latVel;
          var past = RC.vehicleBreach.drive(me, 1 / me.invMass);
          state.speed *= past;
          latVel *= past;
          me.vx = me.vz = 0;
        }
        v = state.speed;
      }
    }
    /* A few millimetres of separation between successive corner hits
       are still one scrape. Rearm damage only after clearing that surface. */
    if (sweep && fixedContacts.size) {
      me.x = state.pos.x;
      me.z = state.pos.z;
      me.hx += 0.15;
      me.hz += 0.15;
      solids.forEach(function (wall) {
        var key = wall.key || wall;
        if (fixedContacts.has(key) && fixedHit(me, wall)) contacts.add(key);
      });
    }
    fixedContacts = contacts;
    slideVehicles(dt);
    if (sideTurn) {
      var bend = clamp(sideTurn, -SIDE_TURN_RATE * dt, SIDE_TURN_RATE * dt);
      state.heading += bend;
      sideTurn -= bend;
    }

    /* ride at the ground below: body plane through the wheel samples,
       per-wheel residuals, flat contact shadow */
    var hitF = state.contact ? state.speed + beforeX * sinH + beforeZ * cosH : 0;
    var hitR = state.contact ? latVel - beforeX * cosH + beforeZ * sinH : 0;
    applyTerrain(dt, false, hitF, hitR);
    if (canTip) rollOver(dt, mesh, motion.ay, motion.front.loadN + motion.rear.loadN, hitR);

    /* tyre spray on a wet road, throttled to avoid flooding the pool */
    if (RC.wetRoads && Math.abs(state.speed) > 3) {
      sprayTimer -= dt;
      if (sprayTimer <= 0) {
        sprayTimer = 0.08;
        RC.wetRoads.spray({ x: state.pos.x, y: mesh ? mesh.position.y : 0, z: state.pos.z,
          heading: state.heading }, wheelRest, state.speed);
      }
    }

    /* speed over the ground, slide included — the skid audio reads this;
       forward speed alone collapses once the car is sideways */
    state.groundSpeed = Math.sqrt(state.speed * state.speed + latVel * latVel);
    state.wheelSlip = Math.min(SLIP_MAX, Math.abs(motion.driven.slip));
    var lateralSlip = Math.max(Math.abs(latVel) / Math.max(Math.abs(state.speed), SLIP_V_FLOOR),
      Math.abs(motion.front.slipAngle), Math.abs(motion.rear.slipAngle));
    state.slip = Math.min(SLIP_MAX, Math.max(lateralSlip, state.wheelSlip, Math.abs(motion.rear.slip)));
    absV = Math.abs(state.speed);

    wheelSpeed = Math.abs(motion.driven.omega) * tyreRadius;

    /* session odometer: distance actually moved this frame (pos delta,
       so impact pushes count); reset re-syncs the reference so
       teleports add no fake distance */
    if (lastOdoPos) {
      var odx = state.pos.x - lastOdoPos.x;
      var odz = state.pos.z - lastOdoPos.z;
      state.odometer += Math.sqrt(odx * odx + odz * odz);
      lastOdoPos.copy(state.pos);
    } else {
      lastOdoPos = state.pos.clone();
    }

    sync();
    if (canTip) {
      RC.vehicleRoll.pose(mesh, state.pos, state.heading,
        mesh === root && contactShadow ? shadowGround : null);
      /* the cabin he sits in goes over with a taken vehicle too */
      if (mesh !== root) {
        root.position.copy(mesh.position);
        root.rotation.z = mesh.rotation.z;
      }
    }
    var lying = canTip && driving && RC.vehicleRoll.state.angle > 0.8 && state.groundSpeed < 1 &&
      !(RC.arrest && RC.arrest.active) && !(RC.player && RC.player.state && RC.player.state.mode === 'foot');
    offerRecovery(lying);

    /* Road car pivots combine steer and spin in YXZ. The own sedan
       has a separate spin child under each steering pivot. */
    var rolling = mesh === root ? wheels : mesh.userData.wheels || [];
    for (var i = 0; i < rolling.length; i++) {
      var w = rolling[i], data = w.userData;
      var front = data.steerable || data.front || data.axle === 'front';
      if (front) {
        if (!data.spin && w.rotation.order !== 'YXZ') w.rotation.reorder('YXZ');
        w.rotation.y = -steerVis;
      }
      var spin = data.spin || w;
      spin.rotation.x -= front ? motion.front.angle : motion.rear.angle;
    }
    /* the springs above carry the sedan and road cars; a box model is posed */
    if (hurt && mesh !== root && !chassis) RC.models.wheelDamage.pose(wheelRig(mesh));
    else RC.models.wheelDamage.visual(mesh);
    scrape(dt, hurt);
    /* The spin group's +Z axis points at the driver, so a positive
       rotation.z turns the wheel counterclockwise from the seat (top
       towards the left). Left steer gives a negative steerVis, hence
       the minus sign; the road wheels above use -steerVis in Y. */
    if (wheelSpin) wheelSpin.rotation.z = -steerVis * rack.ratio;
    if (mesh !== root && RC.models.firetruckCabin) {
      RC.models.firetruckCabin.update(mesh, -steerVis * rack.ratio, state);
    }
    if (mesh !== root && RC.models.fleetCabins) {
      RC.models.fleetCabins.update(mesh, -steerVis * rack.ratio, state);
    }
    if (fitted) {
      if (fitted.wheel && wheelSpin) fitted.wheel.rotation.z = wheelSpin.rotation.z;
      if (fitted.pose && cockpit) fitted.pose(dt, !braking && !!(throttle || brake), braking);
    }
    /* backing up, the "brake" key is the accelerator */
    if (driverPose && cockpit) driverPose(dt, !braking && !!(throttle || brake), braking);
    /* Reverse drive does not light the brake lamps. */
    lightBrakes(braking);
    if (signals) signals(reversing);
    if (updateLights) updateLights();
    if (gaugeUpdate) gaugeUpdate(state.speed, state.rpm, state.odometer, state.boost);
    if (fitted && fitted.gauges) fitted.gauges(state.speed, state.rpm, state.odometer, state.boost);
    syncLights();
    skidUpdate(dt, driving);
    updateParts(dt);
    updatePanels(dt);
    updateHealth(dt);
    if (window.RC && RC.carFirefx && typeof RC.carFirefx.update === 'function') {
      RC.carFirefx.update(dt);
    }
    if (RC.models.exhaustFlames) RC.models.exhaustFlames.update(dt);
  }

  var api = {
    paintedWindow: paintedWindow,
    init: init,
    reset: reset,
    update: update,
    hideFireWarning: function () { showWarning('', false); },
    health: {
      max: HEALTH_MAX,
      of: healthOf,
      damage: damageHealth,
      char: charHealth,
      all: healthRoots,
      wreck: wreckHealth,
      dress: dressHealth,
      reset: resetHealth,
      condition: conditionOf,
      isCondition: isCondition,
      restore: restoreCondition,
      state: function (root) {
        var e = healthEntry(root, false);
        return e ? e.state : 'ok';
      }
    },
    /* The seated driver follows the sprung body through glass or an open door. */
    exposedCabin: function () {
      return panels && !cockpit && exterior.visible && root.visible ? exterior : null;
    },
    setCockpitView: setCockpitView,
    /* a walker run down: the felt half of the hit (pedestrians.js) */
    personImpact: personImpact,
    /* parked cars can stand somewhere else after a round reset:
       collect the solid things again on the next update */
    refreshObstacles: function () { obstacles = null; },
    shoveVehicle: shoveVehicle,
    standing: standing,
    sweepCruiser: sweepCruiser,
    wheelNodes: function (mesh) { return mesh === root ? wheels : mesh.userData.wheels; },
    puncture: function (mesh, index) {
      if (RC.cheats && RC.cheats.protectsVehicle(mesh)) return false;
      var rig = wheelRig(mesh);
      if (!RC.models.wheelDamage.puncture(rig, index)) return false;
      if (mesh !== drivenRoot()) RC.models.wheelDamage.pose(rig);
      return true;
    },
    /* the bonnet, doors and boot of any car, cut if they were not yet */
    panels: function (mesh) { return mountsOf(mesh === api.mesh ? root : mesh); },
    /* a car left at speed rolls on by itself until it stands or hits */
    coast: function (mesh, vx, vz) {
      setSkid(atMesh(mesh), { vx: vx, vz: vz, yawRate: 0 });
    },
    /* a vehicle that still slides from a crash */
    sliding: function (mesh) { return skidding.some(function (v) { return v.mesh === mesh; }); },
    solidsNear: solidsNear,
    contactVehicles: contactVehicles,
    contactPush: contactPush,
    crash: crashDamage,                /* (mesh, m/s of impact) */
    refreshSolids: function () { if (obstacles) buildObstacles(); },
    shoveStanding: shoveStanding,
    sweepMarks: sweepMarks,
    blast: blast,
    addDynamicStatic: addDynamicStatic,
    removeDynamicStatic: removeDynamicStatic,
    groundHeight: groundHeight,
    surfaceAt: surfaceAt,
    state: state,
    /* the brake lamps of the vehicle he drives, as his own screen shows
       them (lightBrakes above): what a friend's copy should show too */
    braking: function () { return !!atWheel.braking; },
    mesh: null,
    maxSpeed: DEFAULTS.maxSpeed
  };
  return api;
})();
