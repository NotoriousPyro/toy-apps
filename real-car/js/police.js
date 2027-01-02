/* Real Car — police: wanted level 0–5, cruiser pursuit, Busted.
 *
 * RC.police = { init(scene), update(dt), reset(), setWanted(n),
 *   addStars(n), report(event, detail), respawn(), state: { wanted } }
 *
 * Stars rise one at a time from speeding (checked here against the road
 * class limit) and from crimes other modules report through report()
 * (collisions, car theft, harm to a person, moving-car jacking, shootings
 * with witnesses). Each event respects its data threshold and a per-event
 * cooldown, capped at the data maximum. Cruisers are traffic vehicles
 * sent from patrol posts (police-dispatch.js): they steer toward the
 * player at every node, flash their light bar and run the police siren
 * while within siren range. Stars clear one at a time when every cruiser
 * stays beyond the data escape distance for the data escape time, once a
 * cruiser has come within that distance. With no cruiser left, or after
 * 90 s without one arriving, the star still clears. A stopped cruiser in
 * range starts an interruptible approach. Only completed cuffing
 * shows Busted, and respawn() clears the stars and places the car
 * stationary at the nearest respawn spot.
 *
 * Proportionate stopping, by wanted stars (higher stars
 * mean stronger attempts to stop the player):
 * one cruiser per star; the pursuit target is the road class limit plus
 * a per-star margin from the data (1 star: margin 0, containment — the
 * cruiser holds the limit, so a legal-limit driver is followed but not
 * closed on and a speeder opens the escape gap; 2-3 stars: margin above
 * 0, closing on a legal-limit driver; driving faster than limit plus
 * margin still escapes); at 3 stars a cruiser that gets ahead of the
 * player within block range slows to a fraction of the player's speed
 * and holds the lane — a rolling roadblock the player must brake or
 * swerve around. Behind a moving player cruisers hold a star-scaled
 * following distance (10 m at 1 star down to contact range at 3 stars)
 * and close in for the arrest once the player slows; below the top star
 * all of it non-graphic, no damage and no physics pushed into the player
 * car.
 *
 * Takedown attempts: at 3 stars,
 * and only there, one cruiser at a time close behind or alongside a
 * fleeing driver leaves the graph and drives at him — a ram straight
 * from behind, or a PIT that pulls alongside and steers into his rear
 * quarter — instead of only following. An attempt starts only while the
 * player is on the road and moving faster than catch speed (a slow
 * player is arrested by the ordinary close-in, never rammed), runs on a
 * per-cruiser cooldown with a gap between attempts, and ends once the
 * hit has landed (a short sustained push), when it times out, when the
 * player slows, leaves the road or pulls away; the cruiser then eases back onto the graph. The
 * contact itself is resolved by the car module exactly like any traffic
 * contact — the shove, speed loss and deflection are the player car's
 * own collision response, nothing is written into it from here. One and
 * two stars never attach, and the off-road and on-foot regimes are
 * untouched.
 *
 * Roadblock attempts: from
 * 2 stars police also try stationary roadblocks — cruiser cars parked
 * across the player's road ahead on the graph, on top of the chase,
 * which stays untouched; 1 star keeps chase-only. Attempts come due on
 * a per-star cooldown and place cars with a per-star chance (the
 * module rand, deterministic seed): higher stars mean sooner, likelier
 * attempts with more cars — one car across the player's half at 2
 * stars, two across both halves at 3 (a narrow country road takes one). A block is placed far up the road
 * (at least ROADBLOCK_AHEAD, further with speed: reaction time plus the
 * braking distance plus a margin), so it comes into view as a speck in
 * the haze and leaves room to stop. Its cars only ever leave unseen: far
 * away, or behind the player. That also holds when the stars drop below
 * 2; until then they stand with their lights off and catch nobody.
 * The cars are static meshes like the world's parked cars (ambient traffic does not
 * yield to them),
 * tagged userData.roadblock, light bars flashing and siren in range
 * like cruisers. A player slow within catch range of a block car is
 * caught there (Busted), so a block that makes the player stop works
 * as the attempt; swerving around at speed beats it.
 *
 * Speed integration: the traffic module moves every vehicle at its road
 * class speed and brakes anything higher back toward it each frame, so
 * writing v.speed here loses that fight. matchSpeeds instead adds the
 * pursuit excess to v.progress after traffic has integrated the frame,
 * keeps a gap to same-lane traffic ahead, and leaves hard stops
 * (red lights, the player directly ahead) untouched.
 *
 * report() star semantics for shootings: the victim never counts as
 * their own witness — the weapons module excludes the victim root from
 * its witness and officer counts, so the payload numbers are used as
 * they arrive.
 * Gunfire alone requires nearby police. Damage to a person is reported
 * separately, including civilian witnesses and delayed escalation for
 * unwitnessed harm. An officer hit carries its own two-star penalty.
 *
 * Off-road pursuit: when the player is beyond OFF_ROAD from a centerline,
 * flagged cruisers ease directly toward him with a cached-footprint
 * look-ahead. When he returns, they align with and rejoin a non-ramp edge
 * before traffic resumes. Ordinary road pursuit and wanted-zero traffic
 * keep the existing graph path.
 *
 * Classic script, self-registers on window.RC. THREE is used only inside
 * function bodies; no DOM.
 */
window.RC = window.RC || {};
RC.police = (function () {
  'use strict';

  /* Judgment calls the data leaves to the module. */
  var FACE_NEAR = 15;         /* m: an officer this near knows the face at the wheel */
  var SPEED_COOLDOWN = 10;    /* s between stars for separate speeding incidents */
  var REPORT_COOLDOWN = 4;    /* s dedupe window for reported crimes */
  var CATCH_RADIUS = 6.5;     /* m: a cruiser this close means caught */
  var CATCH_KMH = 10;         /* ...while the player is slower than this */
  var THREAT_SECONDS = 4;     /* s without shooting before police approach */
  var ARREST_HOLD = 5;        /* s before another arrest attempt may start */
  var RETURN_FIRE_EVERY = 2.2; /* s between the officers' return shots */
  var RETURN_FIRE_RANGE = 45;  /* m: cruisers this close return fire */
  var CRUISE_MIN = 6;         /* m/s: cruisers still close in on a slow player */
  var SIREN_RANGE = 70;       /* m: same range ambient sirens use */
  var LANE = 1.75;            /* lane center offset, mirrors traffic */
  var OFF_ROAD = 10;          /* m from the centerline: beyond this, no limit */
  var OFF_ROAD_FOOT = 4;      /* m: on foot the pavement is already out of reach of the lanes */
  var FOOT_DIRECT = 40;       /* m: this close to a walker, cruisers drive straight at them */
  var DRIVE_DIRECT = 45;      /* m: off-road player, commit even with an obstructed approach */
  var VERGE_RD = 4;           /* m from the centerline: past this a driving player is off the lanes (on the verge) */
  var VERGE_DIRECT = 25;      /* m: player on the verge, cruisers this close commit to intercept instead of driving past */
  var SEARCH_STOOD = 12;      /* s at a standstill before a searching car turns round */
  var SEARCH_WAVE = 20;       /* s between reinforcements of a five-star search */
  var ESCAPE_ARRIVAL = 90;    /* s a far spawn gets to come within the escape distance */
  var ARREST_DIRECT = 25;     /* m: a slow player, cruisers this close commit to the final arrest approach */
  var GAP_MIN = 6;            /* m: never close on same-lane traffic below this */
  var GAP_FULL = 14;          /* m: beyond this the pursuit excess applies fully */
  var BLOCK_STARS = 3;        /* stars at which cruisers block ahead of the player */
  var BLOCK_RANGE = 45;       /* m ahead of the player a blocking cruiser holds */
  var BLOCK_SLOW = 0.85;      /* blocking cruiser speed = player speed x this */
  var FOLLOW_GAP = [10, 8, 4.5];  /* m behind the player held back by star level */
  var FOLLOW_TAPER = 8;       /* m over which the follow gap tapers in */
  var REAL_GROWTH = 8;        /* m/s2: a cruiser's real speed may grow by at most this in matchSpeeds */
  var ROADBLOCK_STARS = 2;    /* stars at which roadblock attempts start */
  var ROADBLOCK_AHEAD = 260;  /* m ahead of the player a block is placed, at least */
  var ROADBLOCK_MIN = 200;    /* m: nearest a block may appear where the road ends */
  var ROADBLOCK_REACT = 2.5;  /* s of driving added before the braking distance */
  var ROADBLOCK_BRAKE = 8;    /* m/s2 assumed for the player's braking */
  var ROADBLOCK_MARGIN = 60;  /* m left over after stopping */
  var ROADBLOCK_NODE = 16;    /* m a block keeps clear of an intersection */
  var ROADBLOCK_BARRIER = 60; /* m a block keeps clear of the highway's closed ends */
  var ROADBLOCK_RETRY = 2;    /* s until the next look when no road fits */
  var ROADBLOCK_COOLDOWN = [20, 12]; /* s between attempts, by stars minus ROADBLOCK_STARS */
  var ROADBLOCK_CHANCE = [0.7, 0.98]; /* chance a due attempt places cars */
  var ROADBLOCK_CARS = [1, 2];  /* cars per attempt: player's half, then both halves */
  var ROADBLOCK_OFFSET = 3;   /* m from the centerline a block car's center sits */
  var WHEELBASE = 2.7;        /* m between the axles of a cruiser */
  var REAR_AXLE = 1.35;       /* m from its middle back to the axle that does not steer */
  var STEER_MAX = 0.55;       /* rad at the front wheels: turns in a circle of 9 m, */
  var STEER_RATE = 1.8;       /* rad/s they are turned at */
  var TURN_RADIUS = WHEELBASE / Math.tan(STEER_MAX);
  var SIDE_GRIP = 11;          /* m/s2 the tires hold in a bend */
  var CATCH_UP = 1.25;        /* times the pursuit speed off its lane: bends cost it time */
  var LEAD_TIME = 1.2;        /* s at most that it aims ahead of a moving car */
  var STEERS = [-1, -0.5, -0.2, 0, 0.2, 0.5, 1]; /* shares of the lock a plan tries, */
  var STEERS_BACK = [-1, -0.5, 0, 0.5, 1];
  var PLAN_EVERY = 0.12;      /* s between two plans */
  var PLAN_STEP = 0.6;        /* m between two poses of a plan */
  var PLAN_MIN = 0.6;         /* m: a shorter move is not worth starting */
  var BACK_COST = 2.5;        /* a metre in reverse counts as this many, */
  var BACK_COST_LOW = 1.2;    /*    and where it cannot turn round at all */
  var GEAR_COST = 2;          /* m that a change of direction counts as */
  var BODY_ROUND = 1.3;       /* m: two circles stand for the body against walls, */
  var BODY_ROUND_AT = 1.25;   /*    this far before and behind the middle */
  var BODY_GAP = 0.35;        /* m kept from other cars */
  var ROUTE_STEP = 1;         /* m between two poses of a turn in a tight spot */
  var ROUTE_MOST = 3500;      /* poses looked at for one such turn, */
  var ROUTE_EVERY = 1.5;      /* s between two searches, */
  var ROUTE_OFF = 1;          /* rad: for a target farther to the side than this */
  var SHUFFLE_MAX = 12;       /* changes of direction on one spot before a rest */
  var SHUFFLE_REST = 5;       /* s */
  var DIRECT_ACCEL = 6;       /* m/s2 while cutting across open ground */
  var DIRECT_BRAKE = 10;      /* m/s2 for an obstacle or arrest stop */
  var DIRECT_RADIUS = 1.8;    /* m: cruiser clearance in the look-ahead */
  var FIRE_WALL_GAP = 0.25;   /* m: officer on foot beside a wall */
  var LEFT_CAR_X = 0.95;      /* m: half width and half length of a car, */
  var LEFT_CAR_Z = 2.3;       /*    for the empty one and the cruiser at it */
  var LEFT_CAR_ROOM = 0.4;    /* m a cruiser keeps from the empty car */
  var PASS_ON_ROAD = 5;       /* m from the middle of the road a cruiser still passes it on, */
  var OFF_LANE_COST = 12;     /*    and the way round it takes to stay there */
  var BACK_SPEED = 2.5;       /* m/s in reverse */
  var DIRECT_CELL = 20;       /* m: static footprint grid cell */
  var DIRECT_REJOIN = 0.5;    /* m outside the lane before graph handback */
  var DIRECT_ALIGN = 0.9;     /* heading dot road tangent required to rejoin */
  var RETURN_SPEED = 5;       /* m/s at least while returning to an eligible road */
  var RETURN_FACING = 0.6;    /* rad off the road's direction at a forced handback */
  var RETURN_GIVE_UP = 20;    /* s after which it is handed back however it stands */
  var DIRECT_DETOUR_PUSH = 3;   /* m a detour corner node clears its box per axis */
  var DIRECT_DETOUR_CELL = 100; /* m around cruiser and player to gather detour boxes */
  var DIRECT_DETOUR_RANGE = 150;/* m: beyond this the line check waits for the approach */
  var DIRECT_DETOUR_CHECK = 0.4;/* s between line-to-player checks */
  var DIRECT_DETOUR_REPLAN = 1.5;/* s between detour replans */
  var DIRECT_DETOUR_LEG = 230;  /* m: longest leg the detour planner will test */
  var DIRECT_DETOUR_KEEP = 15;  /* s after a plan before distance ends the chase */
  var DIRECT_DETOUR_BOXES = 40; /* most boxes one detour plan considers */
  var SHARE_EVERY = 0.5;      /* s between two looks at who goes where */
  var LEAD_KEEP = 15;         /* m another must be nearer to take over the lead */
  var CUT_MIN_SPEED = 6;      /* m/s: a slower player is not cut off but closed in on */
  var CUT_PACE = 15;          /* m/s a cruiser makes over a few streets */
  var CUT_LATE = 2;           /* s after him that still count as in time */
  var CUT_TURN = 9;           /* s to turn round in the street first */
  var CUT_NEAR = 30;          /* m: this close it stays with him */
  var CUT_LEAVE = 40;         /* m: he comes this close, it goes for him */
  var CUT_WAIT = 25;          /* m from the junction it stops driving with the traffic */
  var CUT_STOP = 8;           /* m from the middle of the junction where it waits */
  var FLANK_SIDE = 3.5;       /* m beside him for the second and third one */
  var ROUTE_LOOK = 0.25;      /* s between two looks at the way */
  var HELD_MAX = 1.5;         /* s in a queue before it drives round it */
  var TURN_SURE = 1.5;        /* s the way back must stay the better one */
  var TURN_AGAIN = 20;        /* s before it may turn round in a street again */
  var JOIN_ROOM = 14;         /* m left to the junction to go back into the traffic */
  var JOIN_SIDE = 1.2;        /* m beside the lane, */
  var JOIN_ALIGN = 0.95;      /*    and nose along it, that traffic eases out */
  var BARRIER_Z = 566;        /* closed highway ends in traffic.js */
  var TAKEDOWN_STARS = 3;     /* stars at which cruisers attempt ram/PIT takedowns */
  var TAKEDOWN_MIN_SPEED = 8; /* m/s: only a driver moving at least this fast is rammed */
  var RAM_RANGE = 30;         /* m behind the player a ram attempt may start from */
  var RAM_LAT = 3.5;          /* m sideways: within this a trailing cruiser rams straight */
  var RAM_CLOSING = 6;        /* m/s over the player's speed a rammer may drive */
  var RAM_STOP = 3.5;         /* m from the player center a rammer's step is capped at */
  var RAM_CONTACT_PD = 5;     /* m: this close with the contact flag set, the hit has landed */
  var RAM_DEEP_PD = 2.2;      /* m: overlap this deep ends the attempt at once */
  var RAM_PUSH_TIME = 0.6;    /* s of sustained contact that ends a ram attempt */
  var RAM_TIME = 5;           /* s a ram attempt runs before it is broken off */
  var TAKEDOWN_GAP = 8;       /* s between takedown attempts, one at a time */
  var TAKEDOWN_COOLDOWN = 12; /* s a cruiser sits out after its attempt */
  var TAKEDOWN_RETURN_MAX = 4; /* s the eased handback may take before it is forced */
  var CONTAIN_SPEED = 11;     /* m/s: a driver slowing below this gets a rolling roadblock, */
  var CONTAIN_RELEASE = 15;   /*    which gives up when he is faster than this again */
  var CONTAIN_RANGE = 45;     /* m: only cruisers this near take a place in it */
  var CONTAIN_AHEAD = 6.2;    /* m from his middle to a car in front or behind */
  var CONTAIN_BESIDE = 3.3;   /* m from his middle to the car alongside */
  var CONTAIN_PASS = 3.8;     /* m to the side a car keeps while it comes past him */
  var CONTAIN_BRAKE = 2.5;    /* m/s2: a car slides into its place gently */
  var CONTAIN_GAIN = 6;       /* m/s over his speed at most to get there */
  var BOXED = 9;              /* m: cruisers this near can have him boxed in */
  var GIVEN_UP = 2;           /* s at a standstill: he is cooperating */
  var CONTAIN_LOOK = 10;      /* m past its place a car aims while he rolls */

  var scene = null;
  var graph = null, nodes = null, edges = null, incident = {};
  var state = { wanted: 0, escapeSeenNear: false, searching: false };
  var escapeWait = 0;         /* s wanted without a cruiser having come near yet */
  var cruisers = [];
  var roadblocks = [];       /* stationary block cars: { mesh, x, z, fx, fz, born, phase } */
  var roadblockTimer = 0;
  var takedownTimer = 0;
  var containing = false, stillSince = null;
  var time = 0, escapeTimer = 0, speedTimer = 0;
  var nextWave = 0;           /* when a five-star search is next reinforced */
  var leadCar = null, shareT = 0, routedAt = -1;   /* the cruiser that stays on the player */
  /* Risk analysis: the player is an active threat while he is shooting at
     the police or has shot at them within the last few seconds. No arrest
     attempt may start while the threat holds - resist means fight back. */
  var threatUntil = -Infinity, arrestHoldUntil = 0, returnFireAt = 0;
  var blockedUntil = 0;       /* no way to his door or opening was found lately */
  /* Once there has been gunfire or an attack on them they remember it, for
     as long as he is wanted: they keep their distance until they see him
     empty-handed with his hands up. quiet: s he has stood giving up. */
  var wary = false, quiet = 0, orderAt = 0;
  var YIELD_WAIT = 2;         /* s of standing still before the gun goes down */
  var YIELD_SEEN = 40;        /* m: an officer this near sees what he does */
  /* One additional officer covers an arrest. Live firefights use the
     individual foot officers so each keeps his own shelter and weapon. */
  var fireOfficer = null, fireRig = null, fireGait = null, firePistol = null;
  var fireCruiser = null, fireSpot = null;
  var COVER_WALK = 2.2;       /* m/s round the car */
  var COVER_RANGE = 25;      /* m an officer covers an arrest from */
  var COVER_STAND = 5;       /* m: this near a car he cannot get into, he holds still */
  var CONTEST_REACH = 3;     /* m: this near, an officer keeps him out of the car */
  var FIRE_STANDOFF = 9;     /* m officers on foot stay off while he shoots */
  var fallenOfficers = [];
  var FALLEN_SECONDS = 0.5;   /* s: matches the weapons module's fall */
  var FALLEN_KEEP = 120;      /* m: a body further away is removed */
  /* Officers who lost their cruiser to the player: they go on after him
     on foot. { root, rig, pistol, x, z, v, walk, side, onFoot, officerDown } */
  var footOfficers = [];
  var FOOT_SPEED = 4.5;       /* m/s: a little faster than the player runs */
  /* what a wound leaves of an officer (npc-wounds.js) */
  function stride(root) { return RC.npcWounds ? RC.npcWounds.slow(root) : 1; }
  function reload(root) { return RC.npcWounds ? RC.npcWounds.delay(root) : 1; }
  var FOOT_ROOM = 0.35;       /* m he keeps from walls and cars */
  var FOOT_NEAR = 60;         /* m: this close he keeps the player from escaping */
  var FOOT_KEEP = 140;        /* m: left further behind he is out of the chase */
  var FOOT_HIT_SPEED = 5;     /* m/s: a car this fast knocks him down, */
                              /*    he steps aside for a slower one */
  var cooldowns = {};
  var sirenOn = false;
  var rngState = 20261227;
  var directGrid = null, directVersion = 0;

  function rand() {
    rngState |= 0;
    var t = (rngState += 0x6D2B79F5) | 0;
    t = Math.imul(t ^ (t >>> 15), 1 | t);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function data() { return (RC.data && RC.data.police) || {}; }

  function maxStars() {
    var m = data().maxStars;
    return typeof m === 'number' ? m : 3;
  }

  /* Who the force is after: seat 1 is the player here, 2 to 4 friends in
     a LAN game. record keeps the stars of those it is not after just now. */
  var suspect = 1, record = {}, assaults = {}, caught = 0;
  /* per seat: what of a search waits while the force is after another, and
     when each was last seen */
  var files = {}, seenAt = {}, turnedAt = 0, othersIn = 0;
  var SEEN_FRESH = 0.7;    /* s after the last sighting it still is one */
  var LOST_FOR = 3;        /* s out of sight before the force turns to another in view */

  function friend() {
    return suspect === 1 || !RC.lanPopulation ? null : RC.lanPopulation.suspect(suspect);
  }

  function turnTo(seat) {
    if (seat === suspect) return;
    record[suspect] = state.wanted;
    files[suspect] = { at: lastSight.clone(), timer: escapeTimer, wait: escapeWait,
      near: state.escapeSeenNear };
    suspect = seat;
    searching = false;
    RC.policeSight.reset();
    RC.policeSearch.seat(seat);
    var file = files[seat];
    state.wanted = record[seat] || 0;
    /* where he was last seen, not where he is now */
    if (file && state.wanted) lastSight.copy(file.at);
    else if (playerPos()) lastSight.copy(playerPos());
    escapeTimer = file ? file.timer : 0;
    escapeWait = file ? file.wait : 0;
    state.escapeSeenNear = !!file && file.near;
    caught = 0;
    turnedAt = time;
  }

  /* '' not wanted, 'investigate' not yet seen, 'chase' in sight, 'search' lost */
  function mood(seat) {
    if (!wantedOf(seat)) return '';
    if (seenAt[seat] === undefined) return 'investigate';
    return time - seenAt[seat] < SEEN_FRESH ? 'chase' : 'search';
  }

  function wantedOf(seat) { return seat === suspect ? state.wanted : record[seat] || 0; }

  function forget(seat) {
    if (suspect === seat) { setWanted(0); turnTo(1); }
    delete record[seat];
    delete assaults[seat];
    delete files[seat];
    delete seenAt[seat];
    RC.policeSearch.forget(seat);
  }

  function onFoot() {
    if (friend()) return true;
    var ps = RC.player && RC.player.state;
    return !!(ps && (ps.mode === 'foot' || ps.mode === 'tank') && ps.pos);
  }

  function playerPos() {
    var f = friend();
    if (f) return f.pos;
    /* on foot the police track the walker, not the parked car */
    if (onFoot()) return RC.player.state.pos;
    return (RC.car && RC.car.state && RC.car.state.pos) || null;
  }

  function playerSpeed() {
    var f = friend();
    if (f) return f.speed;
    if (onFoot()) return Math.abs(RC.player.state.speed || 0);
    return (RC.car && RC.car.state) ? Math.abs(RC.car.state.speed) : 0;
  }

  /* Nobody outruns a cruiser on foot: a runner can be caught too. */
  function catchable() {
    if (!friend() && RC.homes && RC.homes.active) return false;   /* nobody follows him indoors */
    if (RC.armyBunker.inside(playerPos())) return false;
    if (RC.hospitalFloors && RC.hospitalFloors.upstairs) return false;
    if (!friend() && RC.player.state.mode === 'tank') return false;   /* nobody drags him out of it */
    if (!friend() && RC.tankEntry && RC.tankEntry.active) return false;   /* nor off its turret */
    return onFoot() || playerSpeed() * 3.6 <= CATCH_KMH;
  }

  function playerForward() {
    var f = friend();
    var h = f ? f.heading : onFoot() ? RC.player.state.heading :
      ((RC.car && RC.car.state) ? RC.car.state.heading : 0);
    return { x: -Math.sin(h), z: -Math.cos(h) };
  }

  function stopSiren() {
    if (!sirenOn) return;
    sirenOn = false;
    if (RC.audio && typeof RC.audio.siren === 'function') {
      try { RC.audio.siren(); } catch (e) {}
    }
  }

  /* ---------------- graph ---------------- */

  function buildGraph() {
    graph = (RC.world && RC.world.graph) || (RC.data && RC.data.graph);
    if (!graph || !graph.nodes || !graph.edges) { graph = null; return; }
    nodes = graph.nodes;
    edges = graph.edges;
    incident = {};
    for (var i = 0; i < edges.length; i++) {
      var e = edges[i];
      (incident[e.a] = incident[e.a] || []).push(i);
      (incident[e.b] = incident[e.b] || []).push(i);
    }
  }

  function findEdge(a, b) {
    for (var i = 0; i < edges.length; i++) {
      var e = edges[i];
      if ((e.a === a && e.b === b) || (e.a === b && e.b === a)) return e;
    }
    return null;
  }

  function edgeLen(e) {
    var A = nodes[e.a], B = nodes[e.b];
    var dx = B.x - A.x, dz = B.z - A.z;
    return Math.sqrt(dx * dx + dz * dz) || 1;
  }

  function nearestNode(p) {
    var best = null, bestD = Infinity;
    for (var id in nodes) {
      var n = nodes[id];
      var dx = n.x - p.x, dz = n.z - p.z;
      var d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = id; }
    }
    return best;
  }

  /* ---------------- wanted level ---------------- */

  /* the car the local player is in, as the police would describe it */
  function suspectCar() {
    var ps = RC.player && RC.player.state;
    if (!ps || ps.mode === 'foot') return null;
    return ps.car && ps.car.mesh || RC.car.mesh || null;
  }

  function setWanted(n, officerHit, reportedAt) {
    var v = RC.wantedLevels.clamp(n);
    var old = state.wanted;
    state.wanted = v;
    if (v <= 0) { escapeTimer = 0; state.escapeSeenNear = false; escapeWait = 0; wary = false; quiet = 0; }
    /* a chase nobody reported: whoever saw it saw him as he is */
    if (v <= 0) { RC.policeSearch.reset(); delete seenAt[suspect]; delete files[suspect]; }
    if (!friend()) {
      if (v > 0 && !old && !RC.policeSearch.described()) RC.policeSearch.report(suspectCar());
    }
    if (officerHit) callBackup();
    else if (v > old) {
      /* patrols already out count; only the rest are sent for */
      orderCruisers(v - cruisers.filter(responding).length);
    } else if (v < old) {
      RC.policeDispatch.trim(v - cruisers.filter(responding).length);
      despawnExtras();
    }
    if (v >= ROADBLOCK_STARS && old < ROADBLOCK_STARS) roadblockTimer = 3;
    if (v >= TAKEDOWN_STARS && old < TAKEDOWN_STARS) takedownTimer = TAKEDOWN_GAP;
  }

  function addStars(n, reportedAt) {
    setWanted(RC.wantedLevels.ordinary(state.wanted, n), false, reportedAt);
  }

  function exceptional(event, at, seat) {
    if (event !== 'warhead' || RC.lanPopulation && RC.lanPopulation.guest()) return false;
    turnTo(seat || 1);
    var level = RC.wantedLevels.exceptional(event, state.wanted, 0);
    if (level === state.wanted) return false;
    if (at) lastSight.copy(at);
    setWanted(level, false, at);
    return true;
  }

  function officerAssault(penalty) {
    var settings = data().response;
    var recent = (assaults[suspect] || []).filter(function (at) {
      return time - at <= settings.assaultWindow;
    });
    recent.push(time);
    var ordinary = RC.wantedLevels.ordinary(state.wanted, penalty);
    var level = RC.wantedLevels.exceptional('officerAssault', ordinary, recent.length);
    // A completed escalation must earn fresh evidence after pursuit decays.
    assaults[suspect] = level > ordinary ? [] : recent.slice(-settings.assaults);
    setWanted(level, true);
  }

  function response() {
    var level = state.wanted, rules = data().response;
    return {
      level: level, seat: suspect, searching: searching,
      lastSeen: level ? lastSight.clone() : null,
      tactical: level >= rules.tactical,
      air: level >= rules.air,
      military: level >= rules.military
    };
  }

  function raiseStar(event, reportedAt) {
    var wait = event === 'speeding' ? SPEED_COOLDOWN : REPORT_COOLDOWN;
    var key = suspect === 1 ? event : event + suspect;
    if (typeof cooldowns[key] === 'number' && time - cooldowns[key] < wait) {
      return false;
    }
    cooldowns[key] = time;
    addStars(1, reportedAt);
    return true;
  }

  function findTrigger(event) {
    var list = data().triggers || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].event === event) return list[i];
    }
    return null;
  }

  function passes(trig, detail) {
    var th = trig.threshold || {};
    switch (trig.event) {
      case 'speeding':
        return (detail.overKmh || 0) >= (th.overLimitKmh || 0);
      case 'collision':
        return (detail.impactKmh || 0) >= (th.impactKmh || 0);
      case 'carTheft':
        return !th.parkedCar || detail.parkedCar !== false;
      case 'carJacking':
        return !th.movingCar || detail.movingCar !== false;
      default:
        return true;
    }
  }

  /* Unwitnessed harms, tracked for the linger and
     continued-shooting escalation: { x, z, time, linger, starred }. */
  var incidents = [];

  function thresholdOf(event) {
    var trig = findTrigger(event);
    return (trig && trig.threshold) || {};
  }

  /* Witnesses in a report payload. The weapons module excludes the
     victim root from its counts, so the number is already honest: the
     victim never counts as their own witness. */
  function witnessCountOf(detail) {
    var n = typeof detail.witnessCount === 'number' ? detail.witnessCount
      : (typeof detail.witnesses === 'number' ? detail.witnesses : 0);
    return Math.max(0, n);
  }

  /* Record an unwitnessed incident and check the continued-shooting
     escalation: enough unwitnessed events within the data window near
     the same spot raise a star. */
  function noteIncident(x, z) {
    incidents.push({ x: x, z: z, time: time, linger: 0, starred: false });
    var th = thresholdOf('shooting');
    var need = typeof th.continuedShots === 'number' ? th.continuedShots : 3;
    var win = typeof th.continuedSeconds === 'number' ? th.continuedSeconds : 12;
    var radius = typeof th.lingerRadiusM === 'number' ? th.lingerRadiusM : 30;
    var recent = [];
    for (var i = 0; i < incidents.length; i++) {
      var e = incidents[i];
      if (e.starred || time - e.time > win) continue;
      var dx = e.x - x, dz = e.z - z;
      if (dx * dx + dz * dz <= radius * radius) recent.push(e);
    }
    if (recent.length >= need && raiseStar('shooting')) {
      for (var k = 0; k < recent.length; k++) recent[k].starred = true;
    }
  }

  /* Linger escalation: an unwitnessed incident raises a star when the
     player stays within the data radius for the data seconds. */
  function checkLingering(dt, pp) {
    if (!incidents.length) return;
    var th = thresholdOf('shooting');
    var radius = typeof th.lingerRadiusM === 'number' ? th.lingerRadiusM : 30;
    var need = typeof th.lingerSeconds === 'number' ? th.lingerSeconds : 20;
    var win = typeof th.continuedSeconds === 'number' ? th.continuedSeconds : 12;
    var life = Math.max(need, win) + 30;
    for (var i = incidents.length - 1; i >= 0; i--) {
      var e = incidents[i];
      if (time - e.time > life) { incidents.splice(i, 1); continue; }
      if (e.starred) continue;
      var dx = e.x - pp.x, dz = e.z - pp.z;
      if (dx * dx + dz * dz <= radius * radius) {
        e.linger += dt;
        if (e.linger >= need && raiseStar('shooting')) e.starred = true;
      } else {
        e.linger = 0;
      }
    }
  }

  /* Other modules report crimes here, e.g.
     report('collision', { impactKmh: 30 }),
     report('carTheft', { parkedCar: true }),
     report('shooting', { policeNear: true, x: 1, z: 2 }),
     report('personHarm', { victim: 'pedestrian', witnessCount: 3,
       policeNear: false, x: 1, z: 2 }).
     The weapons report counts officers on foot. Check active cruisers
     against the same radius at the shot origin. */
  function report(event, detail, vehicle, eyewitness) {
    var d = detail || {};
    if (RC.lanPopulation && RC.lanPopulation.guest()) {
      RC.lan.send('crime', [event, d]);
      return true;
    }
    var seat = d.seat || 1;
    if (event === 'alarm') {
      RC.crimeReports.exceptional(event, d, time);
      return dispatchReport({ event: event, seat: seat, scene: d, automatic: true });
    }
    var trig = findTrigger(event);
    if (!trig) return false;
    if (event === 'personHarm') {
      RC.crimeReports.exceptional(event, d, time);
      var before = suspect;
      turnTo(seat);
      var raised = judgeHarm(d, trig.threshold || {});
      if (raised && !friend()) RC.policeSearch.report(suspectCar());
      if (!state.wanted) turnTo(before);
      return raised;
    }
    if (event === 'shooting') {
      if (d.victim === 'officer' || RC.arrest && RC.arrest.active) {
        threaten();
      }
      // The associated assault report owns the penalty for a hit.
      if (d.victim) return false;
    }
    if (!passes(trig, d)) return false;
    var remote = seat !== 1 && RC.lanPopulation && RC.lanPopulation.suspect(seat);
    if (seat !== 1 && !remote) return false;
    var ps = RC.player.state, foot = ps.mode === 'foot';
    var pos = remote ? remote.pos : ps.mode !== 'driving' ? ps.pos : RC.car.state.pos;
    if (!pos) return false;
    var x = Number.isFinite(d.x) ? d.x : pos.x;
    var z = Number.isFinite(d.z) ? d.z : pos.z;
    if (remote && Math.hypot(x - pos.x, z - pos.z) > 8) return false;
    if (!vehicle && !remote && !foot) vehicle = ps.car && ps.car.mesh || RC.car.mesh;
    var y = Number.isFinite(d.y) ? d.y : pos.y + (foot ? 1.3 + RC.homes.height() : 1.1);
    var entry = RC.crimeReports.consider(event, seat, new THREE.Vector3(x, y, z), vehicle, time, d.source, event === 'burglary' && seat === 1 ? eyewitness : null);
    if (entry) {
      if (event === 'shooting') threaten();
      return dispatchReport(entry);
    }
    return false;
  }

  function dispatchReport(entry) {
    var before = suspect, at = entry.scene;
    turnTo(entry.seat);
    if (Number.isFinite(at.x) && Number.isFinite(at.z)) lastSight.set(at.x, at.y || 0, at.z);
    var raised = true;
    /* what the witness saw, not what he has changed into since */
    var saw = !friend() && (entry.vehicle ? entry.car : entry.person || entry.automatic ? null : undefined);
    if (saw !== false && saw !== undefined) RC.policeSearch.report(saw);
    if (entry.automatic) addStars(1, lastSight);
    else raised = raiseStar(entry.event, lastSight);
    if (!state.wanted && !friend()) RC.policeSearch.reset();
    if (!state.wanted) turnTo(before);
    return raised;
  }

  function judgeHarm(d, th) {
    var victim = d.victim || 'pedestrian';
    if (victim === 'officer') threaten();
    if (victim === 'officer' && th.officerVictimInstant) {
      /* Only the attributed harm event dispatches. The accompanying
         shooting report and NPC damage hooks must not send another wave. */
      var penalty = typeof th.officerVictimStars === 'number' ? th.officerVictimStars : 2;
      officerAssault(penalty);
      return true;
    }
    if (d.policeNear && th.policeNearInstant) {
      addStars(1);
      return true;
    }
    var hw = witnessCountOf(d);
    if (hw > 0) {
      var stars = (typeof th.manyWitnesses === 'number' && hw >= th.manyWitnesses &&
        typeof th.manyWitnessesStars === 'number') ? th.manyWitnessesStars : 1;
      addStars(stars);
      return true;
    }
    if (typeof d.x === 'number' && typeof d.z === 'number') noteIncident(d.x, d.z);
    return false;
  }

  function checkSpeeding(dt) {
    speedTimer -= dt;
    if (speedTimer > 0) return;
    speedTimer = 0.25;
    var limits = data().speedLimitsKmh || {};
    var trig = findTrigger('speeding');
    var over = (trig && trig.threshold &&
      typeof trig.threshold.overLimitKmh === 'number')
      ? trig.threshold.overLimitKmh : 20;
    var pp = playerPos();
    if (!pp || !RC.world || typeof RC.world.nearestRoad !== 'function') return;
    var nr = RC.world.nearestRoad(pp);
    if (!nr || !nr['class'] || nr.dist > OFF_ROAD) { RC.crimeReports.endSpeeding(); return; }
    var limit = limits[nr['class']];
    if (typeof limit !== 'number') return;
    var kmh = playerSpeed() * 3.6;
    if (kmh > limit + over && !onFoot()) report('speeding', { overKmh: kmh - limit });
    else RC.crimeReports.endSpeeding();
  }

  /* ---------------- cruisers ---------------- */

  function placeImmediate(v) {
    var A = nodes[v.edge.a], B = nodes[v.edge.b];
    if (!A || !B) return;
    var len = edgeLen(v.edge);
    var ux = (B.x - A.x) / len, uz = (B.z - A.z) / len;
    var d = v.dir > 0 ? v.progress : len - v.progress;
    var fx = ux * v.dir, fz = uz * v.dir;
    v.x = A.x + ux * d - fz * LANE;
    v.z = A.z + uz * d + fx * LANE;
    v.fx = fx; v.fz = fz;
    if (v.mesh) {
      v.mesh.position.set(v.x, 0, v.z);
      v.mesh.rotation.y = Math.atan2(-fx, -fz);
    }
  }

  function clearOfTraffic(x, z, minDist) {
    var list = (RC.traffic && RC.traffic.vehicles) || [];
    for (var i = 0; i < list.length; i++) {
      var o = list[i];
      if (o.dead) continue;
      var dx = o.x - x, dz = o.z - z;
      if (dx * dx + dz * dz < minDist * minDist) return false;
    }
    return true;
  }

  /* A disabled car stays in the street and can be taken, but has nobody
     to send. A surviving officer on foot still counts, even in cover. */
  function responding(v) {
    return !v.dead && !v.officerDown && v.mesh && v.mesh.parent &&
      RC.aiVehicleDamage.mobile(v.mesh);
  }


  /* Retire only abandoned police cars. Keep the nearest four and
     defer cleanup when the excess is close, in view or being taken. */
  function clearAbandoned(pp) {
    if (cruisers.length <= 4) return;
    var view = RC.camera && RC.camera.camera;
    if (!view) return;
    var driven = RC.player.state.car;
    var left = cruisers.filter(function (v) {
      return (v.officerDown || v.driverOut) && !v.dead && v.mesh && !v.skid &&
        (!driven || driven.mesh !== v.mesh) && v !== (RC.arrest && RC.arrest.source);
    });
    if (left.length <= 4) return;
    var facing = view.getWorldDirection(new THREE.Vector3());
    var worst = null, far = 35;
    left.forEach(function (v) {
      var p = v.mesh.position, d = Math.hypot(p.x - pp.x, p.z - pp.z);
      if (d <= far || (p.x - view.position.x) * facing.x +
          (p.z - view.position.z) * facing.z > -5) return;
      worst = v;
      far = d;
    });
    if (worst) removeCruiser(worst);
  }

  function orderCruisers(total) {
    RC.policeDispatch.order(total - RC.policeDispatch.pending(), state.wanted, time);
  }

  function callBackup() {
    var active = cruisers.filter(responding).length;
    /* Fill the missing seats. At full strength allow one extra patrol
       for a hit on a foot officer or roadblock. Never stack waves. */
    orderCruisers(Math.min(maxStars() + 1, Math.max(state.wanted, active + 1)) - active);
  }

  /* A car leaving its post along the road towards the scene. */
  function spawnCruiser(post) {
    var V = RC.models && RC.models.vehicles;
    if (!V || typeof V.cruiser !== 'function') return false;
    var first = nextEdgeToward(post, nearestNode(lastSight), lastSight);
    if (!first) return false;
    var probe = { edge: first.edge, dir: first.dir, progress: 0, mesh: null };
    var len = edgeLen(first.edge);
    for (var along = 0; along <= Math.min(len, 42); along += 14) {
      probe.progress = along;
      placeImmediate(probe);
      if (clearOfTraffic(probe.x, probe.z, 10)) break;
    }
    if (along > Math.min(len, 42)) return false;
    var mesh = V.cruiser();
    if (scene) scene.add(mesh);
    var v = {
      mesh: mesh, type: 'cruiser', edge: first.edge, dir: first.dir,
      progress: probe.progress, speed: 0, age: 0, area: 'police', inbound: true,
      emergency: false, phase: rand(),
      x: 0, z: 0, fx: 0, fz: -1, dead: false
    };
    placeImmediate(v);
    v.myEdge = first.edge;
    cruisers.push(v);
    var list = RC.traffic && RC.traffic.vehicles;
    if (list) list.push(v);
    return true;
  }

  /* Would a car put there be seen to appear? */
  function inView(x, z) {
    var view = RC.camera && RC.camera.camera;
    if (!view) return false;
    var dx = x - view.position.x, dz = z - view.position.z;
    var d = Math.hypot(dx, dz), f = view.getWorldDirection(new THREE.Vector3());
    return d < 260 && dx * f.x + dz * f.z > 0.6 * d * Math.hypot(f.x, f.z);
  }

  function dispatch(pp) {
    if (!state.wanted || !graph) return RC.policeDispatch.trim(0);
    /* a wanted man who has vanished at the top level is headed off */
    var scene = searching && state.wanted >= data().maxStars && RC.policeSearch.ahead(nodes, lastSight);
    if (searching && state.wanted >= data().maxStars && time >= nextWave) {
      nextWave = time + SEARCH_WAVE;
      callBackup();
    }
    RC.policeDispatch.update(time, { graph: graph, scene: scene || lastSight, player: pp,
      seen: inView, spawn: spawnCruiser });
  }

  /* Detach one police car and free its per-instance geometries and
     materials. A traffic reset may already have detached and disposed
     the car, so only a parented mesh is touched. Packed maps and the
     contact shadow texture belong to the fleet and stay. */
  function disposeCarMesh(mesh) {
    if (!mesh || !mesh.parent) return;
    mesh.parent.remove(mesh);
    mesh.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      if (Array.isArray(o.material)) {
        o.material.forEach(function (m) { m.dispose(); });
      } else if (o.material) {
        o.material.dispose();
      }
    });
  }

  function removeCruiser(v) {
    v.dead = true;
    if (fireCruiser === v) hideFireOfficer();
    disposeCarMesh(v.mesh);
    var i = cruisers.indexOf(v);
    if (i >= 0) cruisers.splice(i, 1);
    var list = RC.traffic && RC.traffic.vehicles;
    if (list) {
      var j = list.indexOf(v);
      if (j >= 0) list.splice(j, 1);
    }
  }

  function despawnExtras() {
    var pp = playerPos();
    while (cruisers.filter(responding).length > state.wanted || (!state.wanted && cruisers.length)) {
      var worst = null, worstD = -1;
      for (var i = 0; i < cruisers.length; i++) {
        var v = cruisers[i];
        if (state.wanted && !responding(v)) continue;
        /* its officer is on foot and needs it to walk back to; and with
           the stars gone, none vanishes while being watched */
        if (v.officerOut && v.officerOut.car === v || !state.wanted && inView(v.x, v.z)) {
          v.standDown = !state.wanted;
          continue;
        }
        var dx = pp ? v.x - pp.x : 0, dz = pp ? v.z - pp.z : 0;
        var d = dx * dx + dz * dz;
        if (d > worstD) { worstD = d; worst = v; }
      }
      if (!worst) break;
      removeCruiser(worst);
    }
  }

  /* A car called off goes once nobody sits outside it and nobody looks. */
  function retireStoodDown() {
    for (var i = cruisers.length - 1; i >= 0; i--) {
      var v = cruisers[i];
      if (state.wanted) v.standDown = false;
      else if (v.standDown && !v.officerOut && !inView(v.x, v.z)) removeCruiser(v);
    }
  }

  function clearCruisers() {
    while (cruisers.length) removeCruiser(cruisers[0]);
  }

  function sweepDead() {
    for (var i = cruisers.length - 1; i >= 0; i--) {
      if (cruisers[i].dead) cruisers.splice(i, 1);
    }
  }

  /* ---------------- roadblock attempts ---------------- */

  /* Distance ahead for a new block: far enough to be a speck, and far
     enough to react and stop at the player's speed. */
  function roadblockDistance() {
    var v = playerSpeed();
    return Math.max(ROADBLOCK_AHEAD, v * ROADBLOCK_REACT +
      v * v / (2 * ROADBLOCK_BRAKE) + ROADBLOCK_MARGIN);
  }

  /* Block center that far along the player's travel on the graph, over as
     many edges as it takes, on the straightest continuing road. Where the
     road ends sooner, the furthest spot on it, if that still leaves room.
     Null when the player is off the graph or no spot fits. */
  function roadblockSpot(pp, ahead, nearest) {
    if (!RC.world || typeof RC.world.nearestRoad !== 'function') return null;
    var nr = RC.world.nearestRoad(pp);
    if (!nr || !nr.edge || nr.dist > OFF_ROAD + 4) return null;
    var e = findEdge(nr.edge[0], nr.edge[1]);
    if (!e || e.class === 'ramp' || !nodes[e.a] || !nodes[e.b]) return null;
    var want = ahead || roadblockDistance();
    var least = nearest || Math.max(ROADBLOCK_MIN,
      want - (ROADBLOCK_AHEAD - ROADBLOCK_MIN));
    var len = edgeLen(e);
    var f = playerForward();
    var A = nodes[e.a], B = nodes[e.b];
    var ux = (B.x - A.x) / len, uz = (B.z - A.z) / len;
    var dir = (f.x * ux + f.z * uz) >= 0 ? 1 : -1;
    var start = -(dir > 0 ? nr.t * len : len - nr.t * len);
    var best = null;
    for (var hop = 0; hop < 12; hop++) {
      /* start = road distance from the player to where this edge begins */
      var end = dir > 0 ? e.b : e.a;
      var lo = ROADBLOCK_NODE, hi = len - ROADBLOCK_NODE;
      /* the highway ends at a barrier before its last node */
      if (end === 'H1' || end === 'H5') hi = len - ROADBLOCK_BARRIER;
      var at = Math.max(lo, Math.min(hi, want - start));
      var fx = ux * dir, fz = uz * dir;
      if (hi > lo && start + at >= least) {
        var from = dir > 0 ? A : B;
        best = { x: from.x + fx * at, z: from.z + fz * at, fx: fx, fz: fz,
                 cls: e.class, ang: Math.atan2(-fx, -fz) };
      }
      if (start + len >= want) break;
      var next = continueEdge(end, fx, fz);
      if (!next) break;
      start += len;
      e = next.e; dir = next.dir;
      len = edgeLen(e);
      A = nodes[e.a]; B = nodes[e.b];
      ux = (B.x - A.x) / len; uz = (B.z - A.z) / len;
    }
    return best;
  }

  /* The incident edge at a node that continues most straight along the
     travel direction (no ramps, one-way respected) — the road a driver would continue on. */
  function continueEdge(nodeId, fx, fz) {
    var list = incident[nodeId] || [];
    var best = null, bestDot = 0.3;
    for (var i = 0; i < list.length; i++) {
      var e = edges[list[i]];
      if (e.class === 'ramp') continue;
      var dir = e.a === nodeId ? 1 : -1;
      if (e.oneWay && dir < 0) continue;
      var A = nodes[e.a], B = nodes[e.b];
      if (!A || !B) continue;
      var len = edgeLen(e);
      var ux = (B.x - A.x) / len, uz = (B.z - A.z) / len;
      var dot = ux * dir * fx + uz * dir * fz;
      if (dot > bestDot) { bestDot = dot; best = { e: e, dir: dir }; }
    }
    return best;
  }

  /* Park cruiser cars across the road at the spot: one across the
     player's half, two (3 stars) across both halves, each perpendicular
     to the road. Static meshes like the world's parked cars. */
  function spawnRoadblock(pp) {
    var V = RC.models && RC.models.vehicles;
    if (!V || typeof V.cruiser !== 'function' || !scene) return false;
    var spot = roadblockSpot(pp);
    if (!spot || !RC.roadblockLifetime.room(roadblocks, spot)) return false;
    var idx = Math.max(0, Math.min(ROADBLOCK_CARS.length - 1,
      state.wanted - ROADBLOCK_STARS));
    var cars = ROADBLOCK_CARS[idx];
    var widths = (RC.roads && RC.roads.widths) || {};
    var half = (widths[spot.cls] || 12) / 2;
    var off = Math.min(ROADBLOCK_OFFSET, half - 2.6);
    /* a narrow country road: one car across fills it, two would overlap */
    if (off < 2.6) { cars = 1; off = Math.max(0, Math.min(off, 1)); }
    var rx = -spot.fz, rz = spot.fx;      /* right of the travel direction */
    var placed = 0;
    for (var k = 0; k < cars; k++) {
      var s = cars === 1 ? 1 : (k === 0 ? 1 : -1);
      var px = spot.x + rx * off * s, pz = spot.z + rz * off * s;
      if (!clearOfTraffic(px, pz, 7)) continue;
      var mesh = V.cruiser();
      mesh.position.set(px, 0, pz);
      mesh.rotation.y = spot.ang + Math.PI / 2;
      mesh.userData.roadblock = true;
      if (RC.parkedGround) RC.parkedGround.pose(mesh);
      scene.add(mesh);
      roadblocks.push({
        mesh: mesh, x: px, z: pz,
        fx: spot.fx, fz: spot.fz,
        born: time, phase: rand(),
        aside: cars === 2 ? { x: rx * s, z: rz * s, gone: 0 } : null
      });
      placed++;
    }
    return placed > 0;
  }

  /* What js/stingers.js needs of a chase; its cruiser stands among the
     block cars, so it is solid and a standstill beside it is an arrest. */
  function stingerChase(pp) {
    return { wanted: state.wanted, driving: !friend() && !onFoot(), speed: playerSpeed(), pos: pp,
      place: function (want, least) { return roadblockSpot(pp, want, least); },
      block: function (mesh, x, z, fx, fz) {
        var rb = { mesh: mesh, x: x, z: z, fx: fx, fz: fz, born: time, phase: rand(), stinger: true };
        roadblocks.push(rb);
        return rb;
      },
      unblock: removeRoadblock,
      unseen: function (rb) { return roadblockUnseen(rb, pp); } };
  }

  function removeRoadblock(rb) {
    disposeCarMesh(rb.mesh);
    var i = roadblocks.indexOf(rb);
    if (i >= 0) roadblocks.splice(i, 1);
  }

  function clearRoadblocks() {
    if (RC.stingers) RC.stingers.reset(stingerChase(null));
    while (roadblocks.length) removeRoadblock(roadblocks[0]);
  }

  /* may its cars leave: see js/roadblock-lifetime.js */
  function roadblockUnseen(rb, pp) {
    var others = RC.lanPopulation ? RC.lanPopulation.watchers() : [];
    return RC.roadblockLifetime.removable(rb, [pp].concat(others), cruisers,
      state.wanted >= ROADBLOCK_STARS);
  }

  /* Attempts while the stars are high enough: let old, passed or called
     off blocks go once unseen, then place a new one when the per-star
     cooldown is due and the seeded chance says so. One block at a time. */
  function updateRoadblocks(dt, pp) {
    var on = state.wanted >= ROADBLOCK_STARS;
    for (var i = roadblocks.length - 1; i >= 0; i--) {
      var rb = roadblocks[i];
      if (rb.stinger) continue;   /* js/stingers.js takes its own away */
      if (roadblockUnseen(rb, pp)) removeRoadblock(rb);
      else RC.roadblockLifetime.open(rb, pp, cruisers, dt);
    }
    if (!on) { roadblockTimer = 0; return; }
    if (!RC.roadblockLifetime.due(roadblocks, pp, time) || (RC.stingers && RC.stingers.busy())) return;
    roadblockTimer -= dt;
    if (roadblockTimer > 0) return;
    var idx = Math.max(0, Math.min(ROADBLOCK_COOLDOWN.length - 1,
      state.wanted - ROADBLOCK_STARS));
    roadblockTimer = ROADBLOCK_COOLDOWN[idx];
    if (rand() < ROADBLOCK_CHANCE[idx] && !spawnRoadblock(pp)) {
      roadblockTimer = ROADBLOCK_RETRY;
    }
  }

  /* ---------------- pursuit ---------------- */

  /* Direct mode uses the same solid world footprints as car.js, cached
     once into a small spatial grid. Taken parked cars are checked for
     current world membership at lookup time, so moving one out of the
     world also removes it from the pursuit look-ahead. */
  var DIRECT_BUILDING_NAMES = {
    hospital: 1, shop: 1, blueHouse: 1, station: 1,
    airportHangar: 1, clinic: 1, house: 1, home: 1,
    'cash-and-carry': 1, 'garage-wall': 1
  };
  var DIRECT_NATURE_NAMES = {
    barn: 1, silo: 1, fence: 1, rail_stop: 1,
    tree_round: 1, tree_conifer: 1, tree_fruit: 1
  };

  function clampDirect(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function angleDirect(a) {
    while (a > Math.PI) a -= 2 * Math.PI;
    while (a < -Math.PI) a += 2 * Math.PI;
    return a;
  }

  function buildDirectGrid() {
    /* again once a building has come down, or been put back */
    var damage = RC.buildingDamage, version = damage ? damage.version() : 0;
    if (directGrid && version === directVersion) return;
    var world = scene && scene.getObjectByName ? scene.getObjectByName('world') : null;
    if (!world) return;
    directGrid = {};
    directVersion = version;
    scene.updateMatrixWorld(true);
    var wp = new THREE.Vector3();
    var wq = new THREE.Quaternion();
    var we = new THREE.Euler();
    world.traverse(function (o) {
      /* LOD roots carry the footprint; their level groups repeat it. */
      if (o.parent && o.parent.isLOD) return;
      var hx = 0, hz = 0;
      if (o.name === 'road-closed-barrier') {
        hx = 7.7; hz = 0.35;
      } else if ((DIRECT_BUILDING_NAMES[o.name] || DIRECT_NATURE_NAMES[o.name]) &&
                 o.userData && o.userData.size) {
        hx = o.userData.size.x / 2;
        hz = o.userData.size.z / 2;
        if (o.name.indexOf('tree_') === 0) hx = hz = 0.4;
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
      var rot = we.y, cos = Math.cos(rot), sin = Math.sin(rot);
      function add(x, z, hx, hz, big) {
        var ex = Math.abs(cos) * hx + Math.abs(sin) * hz + DIRECT_RADIUS;
        var ez = Math.abs(sin) * hx + Math.abs(cos) * hz + DIRECT_RADIUS;
        var ob = { x: x, z: z, cos: cos, sin: sin, hx: hx, hz: hz, obj: o, big: big,
          minX: x - ex, maxX: x + ex, minZ: z - ez, maxZ: z + ez };
        var ix0 = Math.floor(ob.minX / DIRECT_CELL), ix1 = Math.floor(ob.maxX / DIRECT_CELL);
        var iz0 = Math.floor(ob.minZ / DIRECT_CELL), iz1 = Math.floor(ob.maxZ / DIRECT_CELL);
        for (var ix = ix0; ix <= ix1; ix++) {
          for (var iz = iz0; iz <= iz1; iz++) {
            var key = ix + ',' + iz;
            (directGrid[key] = directGrid[key] || []).push(ob);
          }
        }
      }
      /* a damaged building is what still stands and its large rubble */
      var ruin = damage && damage.footprint(o);
      if (!ruin) return add(wp.x, wp.z, hx, hz, hx > 1 || hz > 1);
      ruin.forEach(function (b) {
        var at = o.localToWorld(new THREE.Vector3(b.x, 0, b.z));
        add(at.x, at.z, b.hx, b.hz, true);
      });
    });
  }

  function directInWorld(o) {
    var p = o;
    while (p) {
      if (p.name === 'world') return true;
      p = p.parent;
    }
    return false;
  }

  function directStaticHit(x, z) {
    if (!directGrid) return false;
    var key = Math.floor(x / DIRECT_CELL) + ',' + Math.floor(z / DIRECT_CELL);
    var list = directGrid[key];
    if (!list) return false;
    for (var i = 0; i < list.length; i++) {
      var o = list[i];
      if (!directInWorld(o.obj) || x < o.minX || x > o.maxX || z < o.minZ || z > o.maxZ) {
        continue;
      }
      var dx = x - o.x, dz = z - o.z;
      var lx = dx * o.cos - dz * o.sin;
      var lz = dx * o.sin + dz * o.cos;
      var qx = clampDirect(lx, -o.hx, o.hx);
      var qz = clampDirect(lz, -o.hz, o.hz);
      var ddx = lx - qx, ddz = lz - qz;
      if (ddx * ddx + ddz * ddz < DIRECT_RADIUS * DIRECT_RADIUS) return true;
    }
    return false;
  }

  function directMovingHit(x, z, self) {
    var list = (RC.traffic && RC.traffic.vehicles) || [];
    for (var i = 0; i < list.length; i++) {
      var o = list[i];
      if (o === self || o.dead) continue;
      var dx = o.x - x, dz = o.z - z;
      if (dx * dx + dz * dz < 16) return true;
    }
    var burnt = (RC.traffic && RC.traffic.wrecks) || [];
    for (var w = 0; w < burnt.length; w++) {
      var wx = burnt[w].x - x, wz = burnt[w].z - z;
      if (wx * wx + wz * wz < 12) return true;
    }
    for (var k = 0; k < roadblocks.length; k++) {
      var rb = roadblocks[k];
      var rx = rb.x - x, rz = rb.z - z;
      if (rx * rx + rz * rz < 16) return true;
    }
    return false;
  }

  /* The car the player left to walk, as a box like those in the grid, or
     null while he drives. Taken anew every update: it can be hit. */
  function findLeftCar() {
    var st = onFoot() && RC.car && RC.car.state;
    if (!st || !st.pos) return null;
    var cos = Math.cos(st.heading), sin = Math.sin(st.heading);
    var hx = LEFT_CAR_X, hz = LEFT_CAR_Z;
    var ex = Math.abs(cos) * hx + Math.abs(sin) * hz + DIRECT_RADIUS;
    var ez = Math.abs(sin) * hx + Math.abs(cos) * hz + DIRECT_RADIUS;
    return { x: st.pos.x, z: st.pos.z, cos: cos, sin: sin, hx: hx, hz: hz,
      minX: st.pos.x - ex, maxX: st.pos.x + ex, minZ: st.pos.z - ez, maxZ: st.pos.z + ez };
  }

  /* Metres between the outlines of the box o and of a cruiser standing at
     (x, z) with this heading; below 0 they overlap. */
  function carGap(o, x, z, heading, size) {
    var dx = x - o.x, dz = z - o.z;
    if (dx * dx + dz * dz > 100) return Infinity;
    var hx = size ? size.x / 2 : LEFT_CAR_X, hz = size ? size.z / 2 : LEFT_CAR_Z;
    var c = Math.cos(heading), s = Math.sin(heading), gap = -Infinity;
    for (var i = 0; i < 4; i++) {
      var ax = i === 0 ? o.cos : i === 1 ? o.sin : i === 2 ? c : s;
      var az = i === 0 ? -o.sin : i === 1 ? o.cos : i === 2 ? -s : c;
      gap = Math.max(gap, Math.abs(dx * ax + dz * az) -
        o.hx * Math.abs(ax * o.cos - az * o.sin) - o.hz * Math.abs(ax * o.sin + az * o.cos) -
        hx * Math.abs(ax * c - az * s) - hz * Math.abs(ax * s + az * c));
    }
    return gap;
  }
  function leftCarGap(x, z, heading) {
    return leftCar ? carGap(leftCar, x, z, heading) : Infinity;
  }

  function directPathClear(v, heading, distance) {
    var fx = -Math.sin(heading), fz = -Math.cos(heading);
    for (var d = 1.5; d <= distance; d += 1.5) {
      var x = v.x + fx * d, z = v.z + fz * d;
      if (directStaticHit(x, z) || directMovingHit(x, z, v) ||
          leftCarGap(x, z, heading) < LEFT_CAR_ROOM) return false;
    }
    return true;
  }

  function trafficBox(o) {
    var yaw = o.mesh.rotation.y, dim = o.mesh.userData.size;
    return { x: o.x, z: o.z, cos: Math.cos(yaw), sin: Math.sin(yaw),
      hx: dim ? dim.x / 2 : LEFT_CAR_X, hz: dim ? dim.z / 2 : LEFT_CAR_Z };
  }

  /* Traffic can stop or shift sideways between plans. Allow a tight
     cruiser to back out, but never roll deeper into a stopped car. */
  function closingOnTraffic(v, to) {
    var list = RC.traffic.vehicles, size = v.mesh.userData.size;
    var heading = to.h + (v.knockYaw || 0);
    for (var i = 0; i < list.length; i++) {
      var o = list[i];
      if (o === v || o.dead || !o.mesh || Math.abs(o.speed) >= PASS_SLOW ||
          Math.abs(o.x - to.x) > 8 || Math.abs(o.z - to.z) > 8) continue;
      var box = trafficBox(o);
      var next = carGap(box, to.x, to.z, heading, size);
      if (next < 0.08 && next < carGap(box, v.x, v.z, v.mesh.rotation.y, size)) return true;
    }
    return false;
  }

  /* ---- driving on wheels: a cruiser turns only by rolling ---- */

  /* Everything it could touch within reach: walls and posts as boxes for
     the circles of its body, cars as boxes for its outline. */
  function gatherAround(v, pp, reach) {
    var solids = [], cars = [];
    if (directGrid) {
      for (var ix = Math.floor((v.x - reach) / DIRECT_CELL); ix <= Math.floor((v.x + reach) / DIRECT_CELL); ix++) {
        for (var iz = Math.floor((v.z - reach) / DIRECT_CELL); iz <= Math.floor((v.z + reach) / DIRECT_CELL); iz++) {
          (directGrid[ix + ',' + iz] || []).forEach(function (o) {
            if (solids.indexOf(o) < 0 && o.maxX > v.x - reach && o.minX < v.x + reach &&
                o.maxZ > v.z - reach && o.minZ < v.z + reach && directInWorld(o.obj)) solids.push(o);
          });
        }
      }
    }
    function car(x, z, heading, back, o) {
      if (Math.abs(x - v.x) > reach + 3 || Math.abs(z - v.z) > reach + 3) return;
      var size = o && o.mesh && o.mesh.userData.size;
      cars.push({ x: x, z: z, cos: Math.cos(heading), sin: Math.sin(heading),
        hx: size ? size.x / 2 : LEFT_CAR_X, hz: size ? size.z / 2 : LEFT_CAR_Z, back: back,
        vx: o && o.speed > 1 ? o.fx * o.speed : 0, vz: o && o.speed > 1 ? o.fz * o.speed : 0 });
    }
    var traffic = RC.traffic || {};
    (traffic.vehicles || []).forEach(function (o) {
      if (o !== v && !o.dead) car(o.x, o.z, o.mesh ? o.mesh.rotation.y : Math.atan2(-o.fx, -o.fz), false, o);
    });
    (traffic.wrecks || []).forEach(function (o) {
      car(o.x, o.z, o.mesh ? o.mesh.rotation.y : Math.atan2(-(o.fx || 0), -(o.fz || -1)));
    });
    roadblocks.concat(RC.car && RC.car.standing ? RC.car.standing() : []).forEach(function (o) {
      car(o.x, o.z, o.mesh.rotation.y, false, o);
    });
    if (leftCar) cars.push(leftCar);
    var st = RC.car && RC.car.state;
    if (onFoot()) cars.push({ x: pp.x, z: pp.z, cos: 1, sin: 0, hx: 0.4, hz: 0.4 });
    /* forward it may touch him, but not from a place in the roadblock */
    else if (st && st.pos) car(st.pos.x, st.pos.z, st.heading, !v.role);
    return { solids: solids, cars: cars, size: v.mesh && v.mesh.userData.size };
  }

  /* Room left around the cruiser in one pose; below 0 it is too close.
     ahead: seconds from now, for cars that drive on meanwhile. */
  function poseRoom(around, x, z, heading, back, ahead) {
    var room = Infinity, i;
    for (var end = -1; end <= 1; end += 2) {
      var cx = x - Math.sin(heading) * BODY_ROUND_AT * end;
      var cz = z - Math.cos(heading) * BODY_ROUND_AT * end;
      for (i = 0; i < around.solids.length; i++) {
        var o = around.solids[i], dx = cx - o.x, dz = cz - o.z;
        var ox = Math.max(0, Math.abs(dx * o.cos - dz * o.sin) - o.hx);
        var oz = Math.max(0, Math.abs(dx * o.sin + dz * o.cos) - o.hz);
        room = Math.min(room, Math.sqrt(ox * ox + oz * oz) - BODY_ROUND);
      }
    }
    for (i = 0; i < around.cars.length; i++) {
      var other = around.cars[i];
      if (other.back && !back) continue;
      var on = other.vx || other.vz ? ahead || 0 : 0;
      room = Math.min(room, carGap(other, x - (on && other.vx * on), z - (on && other.vz * on), heading, around.size) - BODY_GAP);
    }
    return room;
  }

  /* Roll d metres (below 0 in reverse) with the front wheels at steer: the
     rear axle follows the car, and the nose swings round it. */
  function roll(pose, d, steer) {
    var x = pose.x + Math.sin(pose.h) * REAR_AXLE, z = pose.z + Math.cos(pose.h) * REAR_AXLE;
    var turn = d * Math.tan(steer) / WHEELBASE, mid = pose.h + turn / 2;
    x -= Math.sin(mid) * d;
    z -= Math.cos(mid) * d;
    var h = pose.h + turn;
    return { x: x - Math.sin(h) * REAR_AXLE, z: z - Math.cos(h) * REAR_AXLE, h: h };
  }

  /* What is still to drive from a pose to within stop of the target. */
  function wayLeft(pose, tx, tz, stop) {
    var dx = tx - pose.x, dz = tz - pose.z, far = Math.sqrt(dx * dx + dz * dz);
    if (far <= stop) return 0;
    var off = Math.abs(angleDirect(Math.atan2(-dx, -dz) - pose.h));
    /* inside its turning circle it could only drive round the target */
    var fwd = far * Math.cos(off) + REAR_AXLE, side = far * Math.sin(off) - TURN_RADIUS;
    var circling = Math.sqrt(fwd * fwd + side * side) < TURN_RADIUS - stop;
    return far - stop + 1.8 * TURN_RADIUS * off + (circling ? 2 * TURN_RADIUS : 0);
  }

  /* Choose the gear and the wheel angle: try each along its arc and take
     the one that brings the cruiser nearest to facing and reaching the
     target. Where it cannot turn in one go this gives short moves back and
     forth. free is the clear way along the choice; null when boxed in. */
  function planMove(v, pp, tx, tz, stop) {
    var reach = clampDirect(4 + v.speed * v.speed / 12, 8, 32);
    var start = { x: v.x, z: v.z, h: Math.atan2(-v.fx, -v.fz) };
    var around = v.around = gatherAround(v, pp, reach + 4);
    var lock = Math.min(STEER_MAX, Math.atan(WHEELBASE * SIDE_GRIP / Math.max(1, v.speed * v.speed)));
    var dx = tx - v.x, dz = tz - v.z, far = Math.max(1, Math.sqrt(dx * dx + dz * dz));
    var off = clampDirect(angleDirect(Math.atan2(-dx, -dz) - start.h), -1.5, 1.5);
    var aim = clampDirect(Math.atan(2 * WHEELBASE * Math.sin(off) / far), -lock, lock);
    var best = null, bestCost = Infinity;
    [1, -1].forEach(function (gear) {
      var back = gear < 0, first = poseRoom(around, v.x, v.z, start.h, back);
      if (back && v.speed > 4) return;
      var steers = (back ? STEERS_BACK : STEERS).map(function (k) { return k * lock; });
      if (!back) steers.push(aim);
      steers.forEach(function (steer) {
        var pose = start, free = 0, cost = Infinity;
        while (free < (back ? 7 : reach)) {
          pose = roll(pose, gear * PLAN_STEP, steer);
          var next = poseRoom(around, pose.x, pose.z, pose.h, back,
            (free + PLAN_STEP) / Math.max(3, v.speed));
          /* already touching something: any move that does not press on */
          if (next < Math.min(0, first) - 0.002) break;
          free += PLAN_STEP;
          if (free < PLAN_MIN) continue;
          cost = Math.min(cost, free * (back ? BACK_COST : 1) + wayLeft(pose, tx, tz, stop));
        }
        if (gear !== (v.gear || 1)) cost += GEAR_COST;
        if (cost < bestCost) {
          bestCost = cost;
          best = { gear: gear, steer: steer, free: free };
        }
      });
    });
    return best;
  }

  /* The whole turn in a tight spot, when the target lies behind: the
     cheapest row of arcs, forward and in reverse, after which the cruiser
     faces the target with a clear way ahead. Gives the arcs as
     [{ gear, steer, free }], or null when there is no such turn nearby. */
  function planTurn(v, pp, tx, tz, stop, backCost, step, slack) {
    var around = gatherAround(v, pp, 18);
    var open = [], seen = {}, tried = 0;
    function left(p) {
      var dx = tx - p.x, dz = tz - p.z, far = Math.sqrt(dx * dx + dz * dz);
      p.off = far <= stop ? 0 : Math.abs(angleDirect(Math.atan2(-dx, -dz) - p.h));
      return Math.max(0, far - stop) + TURN_RADIUS * p.off;
    }
    function done(p) {
      if (!p.from || p.off > 0.4) return false;
      for (var q = p, d = 0; d < 5; d++) {
        q = roll(q, 1, 0);
        if (poseRoom(around, q.x, q.z, q.h, false) < -slack) return false;
      }
      return true;
    }
    var first = { x: v.x, z: v.z, h: Math.atan2(-v.fx, -v.fz), cost: 0, gear: v.gear || 1, steer: 0 };
    first.room = poseRoom(around, first.x, first.z, first.h, true);
    slack = Math.max(slack, 0.002 - first.room);
    first.sum = left(first);
    open.push(first);
    while (open.length && tried++ < ROUTE_MOST) {
      var at = 0;
      for (var i = 1; i < open.length; i++) if (open[i].sum < open[at].sum) at = i;
      var p = open[at];
      open[at] = open[open.length - 1];
      open.pop();
      if (done(p)) {
        var arcs = [];
        for (; p.from; p = p.from) {
          var next = arcs[0];
          if (next && next.gear === p.gear && next.steer === p.steer) next.free += step;
          else arcs.unshift({ gear: p.gear, steer: p.steer, free: step });
        }
        return arcs;
      }
      for (var k = 0; k < 6; k++) {
        var gear = k < 3 ? 1 : -1, steer = (k % 3 - 1) * STEER_MAX * 0.95;
        var q = roll(p, gear * step, steer);
        q.room = poseRoom(around, q.x, q.z, q.h, gear < 0);
        if (q.room < -slack) continue;
        q.cost = p.cost + step * (gear < 0 ? backCost : 1) + (gear !== p.gear ? GEAR_COST : 0) +
          (steer !== p.steer ? 0.2 : 0);
        var turns = Math.round(angleDirect(q.h) / (0.13 * step));
        var key = gear + ',' + Math.round(q.x * 2 / step) + ',' + Math.round(q.z * 2 / step) + ',' + turns;
        if (seen[key] <= q.cost) continue;
        seen[key] = q.cost;
        q.gear = gear;
        q.steer = steer;
        q.from = p;
        q.sum = q.cost + left(q);
        open.push(q);
      }
    }
    return null;
  }

  /* The move to make now: the next arc of a turn that is under way, a new
     turn when the target is far to the side, else the best single arc. */
  function chooseMove(v, pp, tx, tz, stop) {
    var turn = v.turnPlan;
    if (turn) {
      var mx = tx - turn.x, mz = tz - turn.z;
      if (time > turn.until || mx * mx + mz * mz > 100) turn = v.turnPlan = null;
      else {
        v.around = gatherAround(v, pp, 8);
        if (moveLeft(v) > 0.02) return v.move;
        if (turn.arcs.length) return turn.arcs.shift();
        turn = v.turnPlan = null;
      }
    }
    var dx = tx - v.x, dz = tz - v.z;
    var off = Math.abs(angleDirect(Math.atan2(-dx, -dz) - Math.atan2(-v.fx, -v.fz)));
    if (v.speed < 3 && off > ROUTE_OFF && dx * dx + dz * dz > stop * stop &&
        time >= (v.turnPlanT || 0)) {
      v.turnPlanT = time + ROUTE_EVERY;
      /* round, else all the way in reverse, else round with a hand's
         breadth to spare */
      var arcs = planTurn(v, pp, tx, tz, stop, BACK_COST, ROUTE_STEP, 0) ||
        planTurn(v, pp, tx, tz, stop, BACK_COST_LOW, ROUTE_STEP, 0);
      if (!arcs) arcs = planTurn(v, pp, tx, tz, stop, BACK_COST, ROUTE_STEP / 2, 0.5 * BODY_GAP);
      if (arcs) {
        v.around = gatherAround(v, pp, 8);
        v.turnPlan = { arcs: arcs, x: tx, z: tz, until: time + 25 };
        return arcs.shift();
      }
    }
    return planMove(v, pp, tx, tz, stop);
  }

  /* Metres of the present move still to roll. */
  function moveLeft(v) {
    return v.move ? Math.max(0, v.move.free - (v.move.rolled || 0)) : 0;
  }

  /* Turning on the spot where nothing is gained: rest now and then. */
  function countShuffle(v) {
    var dx = v.x - (v.shuffleX || 0), dz = v.z - (v.shuffleZ || 0);
    if (dx * dx + dz * dz > 64) { v.shuffleX = v.x; v.shuffleZ = v.z; v.shuffles = 0; }
    v.shuffles = (v.shuffles || 0) + 1;
    if (v.shuffles > SHUFFLE_MAX) { v.shuffles = 0; v.shuffleRest = time + SHUFFLE_REST; }
  }

  /* Large statics only: fences, buildings, barriers, parked cars. Trees
     and other small props stay reactive — the per-frame scan already
     slides around them, and planning around every trunk would flood
     the detour graph. */
  function directBigHit(x, z, radius) {
    radius = radius || DIRECT_RADIUS;
    if (!directGrid) return false;
    var key = Math.floor(x / DIRECT_CELL) + ',' + Math.floor(z / DIRECT_CELL);
    var list = directGrid[key] || [];
    for (var i = leftCar ? -1 : 0; i < list.length; i++) {
      var o = i < 0 ? leftCar : list[i];
      if ((i >= 0 && (!o.big || !directInWorld(o.obj))) || x < o.minX || x > o.maxX || z < o.minZ || z > o.maxZ) {
        continue;
      }
      var dx = x - o.x, dz = z - o.z;
      var lx = dx * o.cos - dz * o.sin;
      var lz = dx * o.sin + dz * o.cos;
      var qx = clampDirect(lx, -o.hx, o.hx);
      var qz = clampDirect(lz, -o.hz, o.hz);
      var ddx = lx - qx, ddz = lz - qz;
      if (ddx * ddx + ddz * ddz < radius * radius) return true;
    }
    return false;
  }

  /* First large static along the segment, as a distance from (x0,z0),
     or -1 when the line is clear. */
  function directBlockAt(x0, z0, x1, z1) {
    var dx = x1 - x0, dz = z1 - z0;
    var len = Math.sqrt(dx * dx + dz * dz);
    if (len < 1.5) return -1;
    for (var d = 1.5; d < len; d += 1.5) {
      var t = d / len;
      if (directBigHit(x0 + dx * t, z0 + dz * t)) return d;
    }
    return -1;
  }

  /* Big-static segment test at planning granularity; the per-frame scan
     remains the fine guard while driving. */
  function directSegClear(x0, z0, x1, z1) {
    var dx = x1 - x0, dz = z1 - z0;
    var len = Math.sqrt(dx * dx + dz * dz);
    if (len < 2) return true;
    for (var d = 2; d < len; d += 2) {
      var t = d / len;
      if (directBigHit(x0 + dx * t, z0 + dz * t)) return false;
    }
    return true;
  }

  var detourTag = 0;
  var leftCar = null;         /* the empty car of a player on foot */

  /* Detour around large statics: a small visibility graph over the
     pushed-out corners of the big boxes near the cruiser and the
     player, shortest clear path between them. Returns the corner
     waypoints after the cruiser, or null when no route exists. */
  function directDetourPlan(v, pp) {
    if (!directGrid) return null;
    var boxes = [];
    var tag = ++detourTag;
    function gather(cx, cz) {
      var ix0 = Math.floor((cx - DIRECT_DETOUR_CELL) / DIRECT_CELL);
      var ix1 = Math.floor((cx + DIRECT_DETOUR_CELL) / DIRECT_CELL);
      var iz0 = Math.floor((cz - DIRECT_DETOUR_CELL) / DIRECT_CELL);
      var iz1 = Math.floor((cz + DIRECT_DETOUR_CELL) / DIRECT_CELL);
      for (var ix = ix0; ix <= ix1; ix++) {
        for (var iz = iz0; iz <= iz1; iz++) {
          var list = directGrid[ix + ',' + iz];
          if (!list) continue;
          for (var i = 0; i < list.length; i++) {
            var o = list[i];
            if (!o.big || o.detourTag === tag || !directInWorld(o.obj)) continue;
            o.detourTag = tag;
            boxes.push(o);
          }
        }
      }
    }
    gather(v.x, v.z);
    gather(pp.x, pp.z);
    if (boxes.length > DIRECT_DETOUR_BOXES) {
      /* keep the boxes nearest the middle of the cruiser-player line */
      var mx = (v.x + pp.x) / 2, mz = (v.z + pp.z) / 2;
      boxes.sort(function (a, b) {
        var da = (a.x - mx) * (a.x - mx) + (a.z - mz) * (a.z - mz);
        var db = (b.x - mx) * (b.x - mx) + (b.z - mz) * (b.z - mz);
        return da - db;
      });
      boxes.length = DIRECT_DETOUR_BOXES;
    }
    if (leftCar) boxes.push(leftCar);
    /* nodes: 0 = cruiser, 1 = player, then four pushed corners per box */
    var nx = [v.x, pp.x], nz = [v.z, pp.z];
    for (var i = 0; i < boxes.length; i++) {
      var o = boxes[i];
      for (var sx = -1; sx <= 1; sx += 2) {
        for (var sz = -1; sz <= 1; sz += 2) {
          var lx = sx * (o.hx + DIRECT_DETOUR_PUSH);
          var lz = sz * (o.hz + DIRECT_DETOUR_PUSH);
          nx.push(o.x + o.cos * lx + o.sin * lz);
          nz.push(o.z - o.sin * lx + o.cos * lz);
        }
      }
    }
    var n = nx.length;
    /* round the empty car by the free lane rather than the pavement */
    var extra = [];
    for (var c = n - 4; leftCar && c < n; c++) {
      var near = RC.world.nearestRoad({ x: nx[c], z: nz[c] });
      if (near && near.dist > PASS_ON_ROAD) extra[c] = OFF_LANE_COST;
    }
    var dist = [], prev = [], done = [];
    for (var i = 0; i < n; i++) { dist.push(Infinity); prev.push(-1); done.push(false); }
    dist[0] = 0;
    for (var iter = 0; iter < n; iter++) {
      var u = -1, bestD = Infinity;
      for (var i = 0; i < n; i++) {
        if (!done[i] && dist[i] < bestD) { bestD = dist[i]; u = i; }
      }
      if (u < 0) break;
      done[u] = true;
      if (u === 1) break;   /* player settled: shortest route found */
      for (var w = 0; w < n; w++) {
        if (done[w] || w === u) continue;
        var dx = nx[w] - nx[u], dz = nz[w] - nz[u];
        var leg = Math.sqrt(dx * dx + dz * dz);
        if (leg > DIRECT_DETOUR_LEG || leg < 0.01) continue;
        leg += extra[w] || 0;
        if (dist[u] + leg >= dist[w]) continue;
        /* a walker may lean on his car: near enough to catch him will do */
        var part = w === 1 && leftCar ? Math.max(0, 1 - (CATCH_RADIUS - 1) / leg) : 1;
        if (!directSegClear(nx[u], nz[u], nx[u] + dx * part, nz[u] + dz * part)) continue;
        dist[w] = dist[u] + leg;
        prev[w] = u;
      }
    }
    if (prev[1] < 0) return null;   /* no route around */
    var pts = [];
    for (var cur = prev[1]; cur > 0; cur = prev[cur]) {
      pts.push({ x: nx[cur], z: nz[cur] });
    }
    pts.reverse();
    return pts;
  }

  /* Intercept detour bookkeeping: enter when a large static blocks the
     line to the player beyond catch reach, follow the planned corner
     waypoints, drop the detour once the line clears. */
  function updateDirectDetour(v, pp, dt) {
    var pd = Math.sqrt((pp.x - v.x) * (pp.x - v.x) + (pp.z - v.z) * (pp.z - v.z));
    if (catchable() && v.speed < 0.5 && pd > CATCH_RADIUS + 0.5) {
      v.directStuckT = (v.directStuckT || 0) + dt;
    } else {
      v.directStuckT = 0;
    }
    if (time < (v.directCheckT || 0)) return;
    v.directCheckT = time + DIRECT_DETOUR_CHECK;
    var blockD = directBlockAt(v.x, v.z, pp.x, pp.z);
    if (blockD < 0) { v.directDetour = null; return; }   /* line clear */
    /* within catch reach past the blocker: bust from the near edge */
    var bt = blockD / pd, bx = v.x + (pp.x - v.x) * bt, bz = v.z + (pp.z - v.z) * bt;
    var emptyCar = leftCar && pd > CATCH_RADIUS && bx > leftCar.minX && bx < leftCar.maxX &&
      bz > leftCar.minZ && bz < leftCar.maxZ;   /* plan the way round it early */
    if (pd - blockD <= CATCH_RADIUS - 0.5 && !(v.directStuckT > 2) && !emptyCar) {
      v.directDetour = null;
      return;
    }
    if (pd > DIRECT_DETOUR_RANGE * (v.directDetour ? 1.5 : 1)) { v.directDetour = null; return; }
    var detour = v.directDetour;
    if (detour && detour.pts.length && time < detour.until) {
      /* fresh plan: string-pull past waypoints the line already clears */
      if (detour.pts.length > 1 &&
          directSegClear(v.x, v.z, detour.pts[1].x, detour.pts[1].z)) {
        detour.pts.shift();
      }
      if (directSegClear(v.x, v.z, detour.pts[0].x, detour.pts[0].z)) return;
      /* first leg blocked: the plan is stale, replan below */
    }
    if (time < (v.directPlanT || 0)) return;
    v.directPlanT = time + DIRECT_DETOUR_REPLAN;
    var pts = directDetourPlan(v, pp);
    v.directDetour = pts && pts.length ? { pts: pts, until: time + 6 } : null;
    if (v.directDetour) v.directRouteT = time + DIRECT_DETOUR_KEEP;
  }

  function attachDirect(v) {
    buildDirectGrid();
    v.directPursuit = true;
    v.directMode = 'intercept';
    v.directRejoinDir = 0;
    v.directRejoinEdge = '';
    v.directDetour = null;
    v.directStuckT = 0;
    v.directCheckT = 0;
    v.directPlanT = 0;
    v.directRouteT = 0;
    v.gear = 1;
    v.wheelAngle = 0;
    v.move = null;
    v.planT = 0;
    v.turnPlan = null;
    v.turnPlanT = 0;
    v.backOn = null;
    v.shuffles = 0;
    v.shuffleRest = 0;
    /* go on from where the nose points now, not along the lane */
    if (v.mesh) {
      if (v.handbackYaw) v.knockYaw = 0;
      v.handbackYaw = false;
      var nose = v.mesh.rotation.y - (v.knockYaw || 0);
      v.fx = -Math.sin(nose);
      v.fz = -Math.cos(nose);
    }
    v.steerYaw = 0;
    v.swerve = 0;
    v.swerveTarget = 0;
    v.myEdge = v.edge;
    v.turn = null;   /* direct mode owns the car — no frozen curve */
  }

  /* ---- who goes where ---- */

  /* Sort the cruisers after a driving player: the nearest one stays on him.
     Each of the others takes a junction ahead of him that it can reach
     about as soon as he does, no two the same one. One that can reach none
     comes up on a side of him that is still free. */
  function shareOut(pp) {
    if (time < shareT) return;
    shareT = time + SHARE_EVERY;
    var units = cruisers.filter(function (v) {
      return !v.dead && !v.officerOut && !v.officerDown;
    });
    function far(v) {
      return Math.sqrt((v.x - pp.x) * (v.x - pp.x) + (v.z - pp.z) * (v.z - pp.z)) - (v === leadCar ? LEAD_KEEP : 0);
    }
    units.sort(function (a, b) { return far(a) - far(b); });
    leadCar = units[0] || null;
    var ahead = searching || onFoot() || playerSpeed() < CUT_MIN_SPEED ? [] : junctionsAhead(pp);
    var side = 1;
    units.forEach(function (v) {
      var had = v.cut;
      v.cut = null;
      v.flank = 0;
      if (v === leadCar) return;
      var best = null, bestCost = Infinity;
      ahead.forEach(function (j) {
        if (j.taken) return;
        var jx = j.x - v.x, jz = j.z - v.z, gap = Math.sqrt(jx * jx + jz * jz);
        var same = had && had.id === j.id;
        /* turning round first takes its time */
        var way = gap * 1.2 / CUT_PACE +
          (!same && gap > CUT_STOP && jx * v.fx + jz * v.fz < 0 ? CUT_TURN : 0);
        var late = way - j.seconds;
        if (late > CUT_LATE + (same ? 2 : 0)) return;
        var cost = way + j.bend * 3 + Math.max(0, late) * 3 - (same ? 5 : 0);
        if (cost < bestCost) { bestCost = cost; best = j; }
      });
      if (best && far(v) > CUT_NEAR) {
        best.taken = true;
        v.cut = best;
      } else {
        v.flank = side;
        side = -side;
      }
    });
  }

  /* The junction the player drives towards and those straight on after it,
     with the seconds until he can be there. A side street is a bet that
     mostly leaves the cruiser on the wrong side of him. */
  function junctionsAhead(pp) {
    var nr = RC.world.nearestRoad(pp), list = [];
    var e = nr && nr.edge && nr.dist <= OFF_ROAD ? findEdge(nr.edge[0], nr.edge[1]) : null;
    if (!e || !nr.tangent) return list;
    var f = playerForward(), toB = f.x * nr.tangent.x + f.z * nr.tangent.z;
    if (Math.abs(toB) < 0.5) return list;
    var pace = Math.max(CUT_MIN_SPEED, playerSpeed());
    var first = toB > 0 ? e.b : e.a, dist = edgeLen(e) * (toB > 0 ? 1 - nr.t : nr.t);
    function add(id, d, bend) {
      list.push({ id: id, x: nodes[id].x, z: nodes[id].z, seconds: d / pace, bend: bend });
    }
    add(first, dist, 0);
    (incident[first] || []).forEach(function (i) {
      var on = edges[i];
      if (on === e || !directEdgeEligible(on)) return;
      var to = on.a === first ? on.b : on.a;
      if (on.oneWay && to === on.a) return;
      /* he goes straight on more often than he turns off */
      var x = nodes[to].x - nodes[first].x, z = nodes[to].z - nodes[first].z;
      var bend = 1 - (x * f.x + z * f.z) / Math.sqrt(x * x + z * z);
      if (bend < 0.6) add(to, dist + edgeLen(on), bend);
    });
    return list;
  }

  /* The way there: over roads, across open ground or through a gap. */
  function findRoute(v, pp) {
    /* one search a frame, they take a few milliseconds */
    if (time < (v.routeT || 0) || routedAt === time) return;
    routedAt = time;
    v.routeT = time + ROUTE_LOOK;
    if (onFoot() || !RC.pursuitRoute) { v.route = null; return; }
    buildDirectGrid();
    /* another goal: how long the last one took says nothing about it */
    var goal = v.cut ? v.cut.id : '';
    if (v.routeGoal !== goal) { v.routeGoal = goal; RC.pursuitRoute.reset(v); }
    var to = v.cut || { x: pp.x, z: pp.z, speed: playerSpeed(),
      heading: RC.car.state.heading };
    var way = RC.pursuitRoute.select(v, to, time, { blocked: directStaticHit });
    /* Two ways of like length: do not turn round for the other one before
       it has stayed the better one for a while. */
    if (!way || !v.route || way === v.route || !isBehind(v, way.aim) || isBehind(v, v.route.aim)) {
      v.behindT = time;
    } else if (time - v.behindT < TURN_SURE) return;
    v.route = way;
  }

  function isBehind(v, p) {
    var x = p.x - v.x, z = p.z - v.z;
    return x * v.fx + z * v.fz < -0.5 * Math.sqrt(x * x + z * z);
  }

  /* The side of the road to drive on: its lane, or beside a queue the
     nearest strip with nothing standing or coming in it. */
  function freeSide(v, road, dir) {
    var t = road.tangent, half = RC.roads.widths[road['class']] / 2 - 1.3;
    var list = RC.traffic.vehicles.concat(RC.traffic.wrecks || []);
    function free(side) {
      return list.every(function (o) {
        if (o === v || (o.dead && !o.wreck)) return true;
        var on = ((o.x - v.x) * t.x + (o.z - v.z) * t.z) * dir;
        var pace = ((o.fx || 0) * t.x + (o.fz || 0) * t.z) * dir * (o.speed || 0);
        if (on < 1 || on > (pace < -2 ? 45 : 22) || pace > v.speed - 1 && pace > 3) return true;
        return Math.abs((-(o.x - road.point.x) * t.z + (o.z - road.point.z) * t.x) * dir - side) > 2.2;
      });
    }
    var sides = [LANE, -LANE, 4.4, -4.4];
    for (var i = 0; i < sides.length; i++) {
      if (Math.abs(sides[i]) <= half && free(sides[i])) return sides[i];
    }
    return LANE;
  }

  /* Off the graph, but its way leads along a road: where to steer, in the
     lane; elsewhere straight at the next point. */
  function routeAim(v) {
    /* half way through turning round it keeps to what it set out for */
    if (v.turnPlan) return { x: v.turnPlan.x, z: v.turnPlan.z };
    var aim = v.route.aim, then = v.route.points[1];
    if (aim.terrain && then && !then.terrain) {
      /* onto the road at a slant, the way it goes on from there */
      var tx = then.x - aim.x, tz = then.z - aim.z, tl = Math.sqrt(tx * tx + tz * tz);
      var slant = Math.min(12, tl) / Math.max(tl, 0.01);
      var p = { x: aim.x + tx * slant, z: aim.z + tz * slant };
      if (directSegClear(v.x, v.z, p.x, p.z)) return p;
    }
    var road = aim.terrain ? null : RC.world.nearestRoad(v);
    if (!road || !road.tangent || road.dist > RC.roads.widths[road['class']] / 2) return aim;
    var t = road.tangent, on = (aim.x - road.point.x) * t.x + (aim.z - road.point.z) * t.z;
    var dir = on < 0 ? -1 : 1, look = Math.max(9, v.speed);
    if (Math.abs(on) < look + 4) return aim;
    var side = freeSide(v, road, dir);
    return { x: road.point.x + t.x * dir * look - t.z * dir * side,
      z: road.point.z + t.z * dir * look + t.x * dir * side };
  }

  /* Rolling along the road its way leads over, in lane: traffic can take it
     on from here at the speed it has. */
  function joinRoad(v) {
    if (v.route.aim.terrain || v.route.mode === 'direct' || v.speed < 3 || (v.gear || 1) < 0) return false;
    var road = RC.world.nearestRoad(v), t = road && road.tangent;
    if (!t || !road.edge) return false;
    var aim = v.route.aim;
    var dir = (aim.x - v.x) * t.x + (aim.z - v.z) * t.z < 0 ? -1 : 1;
    var side = (-(v.x - road.point.x) * t.z + (v.z - road.point.z) * t.x) * dir;
    var e = findEdge(road.edge[0], road.edge[1]);
    if (!e || edgeLen(e) * (dir > 0 ? 1 - road.t : road.t) < JOIN_ROOM) return false;
    return Math.abs(side - LANE) < JOIN_SIDE && (v.fx * t.x + v.fz * t.z) * dir > JOIN_ALIGN &&
      freeSide(v, road, dir) === LANE &&
      directPathClear(v, Math.atan2(-v.fx, -v.fz), 6) && detachDirect(v, road, dir);
  }

  /* Without the player in reach a cruiser follows its route. True when that
     decided what it does. */
  function followRoute(v, pp) {
    var route = v.route;
    v.onRoute = false;
    if (!route || !route.aim) return false;
    if (!v.directPursuit) {
      var ax = route.aim.x - v.x, az = route.aim.z - v.z, far = Math.sqrt(ax * ax + az * az);
      var across = route.mode === 'direct' || route.aim.terrain;
      var wait = v.cut && (v.cut.x - v.x) * (v.cut.x - v.x) + (v.cut.z - v.z) * (v.cut.z - v.z) < CUT_WAIT * CUT_WAIT;
      /* held up behind others */
      /* one waiting for its gap (steerAround) is not held */
      if (v.speed >= 3 || v.turn || v.passCap != null) v.heldT = time;
      if (across || wait || time - (v.heldT || 0) > HELD_MAX) {
        v.heldT = time;
        attachDirect(v);
      } else {
        /* driving away from him: turn round here, not at the next junction */
        if (far > 12 && ax * v.fx + az * v.fz < -0.7 * far && !v.turn && time > (v.turnedT || 0) &&
            directEdgeEligible(v.edge) && v.edge['class'] !== 'highway' &&
            v.progress > JOIN_ROOM && edgeLen(v.edge) - v.progress > JOIN_ROOM) {
          v.turnedT = time + TURN_AGAIN;
          turnBack(v, v.edge, -v.dir);
        }
        return true;
      }
    }
    if (v.backOn) return true;
    if (!v.cut && joinRoad(v)) return true;
    v.directMode = 'intercept';
    v.directRejoinDir = 0;
    v.directRejoinEdge = '';
    v.takedownEnd = null;
    v.onRoute = true;
    return true;
  }

  /* A car as seen from his: metres ahead of him and to his right. */
  function fromPlayer(v, pp, f) {
    var x = v.x - pp.x, z = v.z - pp.z;
    return { ahead: x * f.x + z * f.z, right: z * f.x - x * f.z };
  }

  /* A driver who slows is not pushed: one car gets in front of him, one
     alongside, and one stays behind, and they brake as he does. */
  function containDriver(pp) {
    var driving = state.wanted > 0 && !searching && !onFoot() && !friend() && !RC.arrest.active &&
      time >= threatUntil;
    var speed = driving ? playerSpeed() : 0;
    if (!driving || speed > 0.45) stillSince = null;
    else if (stillSince === null) stillSince = time;
    if (!driving || speed > CONTAIN_RELEASE) containing = false;
    else if (speed < CONTAIN_SPEED) containing = true;
    /* a PIT under way is left its room */
    var busy = cruisers.some(function (v) {
      return !v.dead && (v.directMode === 'ram' || v.directMode === 'pit');
    });
    var f = driving ? playerForward() : null;
    var free = !containing || busy ? [] : cruisers.filter(function (v) {
      return !v.dead && !v.skid && !v.officerOut && !v.officerDown &&
        Math.hypot(v.x - pp.x, v.z - pp.z) < CONTAIN_RANGE &&
        directSegClear(v.x, v.z, pp.x, pp.z);
    });
    function take(score) {
      var best = null;
      free.forEach(function (v) { if (!best || score(v) > score(best)) best = v; });
      if (best) free.splice(free.indexOf(best), 1);
      return best;
    }
    var roles = {};
    if (free.length > 1) {
      roles.lead = take(function (v) {
        return fromPlayer(v, pp, f).ahead + (v.role === 'lead' ? 6 : 0);
      });
    }
    roles.trail = take(function (v) {
      return -fromPlayer(v, pp, f).ahead + (v.role === 'trail' ? 6 : 0);
    });
    roles.flank = take(function (v) {
      return -Math.hypot(v.x - pp.x, v.z - pp.z) + (v.role === 'flank' ? 6 : 0);
    });
    cruisers.forEach(function (v) {
      v.role = v === roles.lead ? 'lead' : v === roles.flank ? 'flank' :
        v === roles.trail ? 'trail' : null;
    });
  }

  /* Where a car in the rolling roadblock steers, and how fast. It comes
     past him well to the side before it moves over in front. */
  function containPlace(v, pp) {
    var f = playerForward(), at = fromPlayer(v, pp, f), speed = playerSpeed();
    var side = at.right < 0 ? -1 : 1;
    var ahead = v.role === 'lead' ? CONTAIN_AHEAD : v.role === 'trail' ? -CONTAIN_AHEAD : 0;
    var right = v.role === 'flank' ? side * CONTAIN_BESIDE : 0;
    var short = ahead - at.ahead;
    if (v.role !== 'trail' && at.ahead < CONTAIN_AHEAD - 1.5 && short > 0.5) {
      right = side * CONTAIN_PASS;
      ahead = Math.abs(at.right) > 2.5 ? Math.min(at.ahead + 14, CONTAIN_AHEAD) : at.ahead + 4;
    }
    var change = Math.sqrt(2 * CONTAIN_BRAKE * Math.abs(short));
    var pace = short > 0 ? speed + Math.min(CONTAIN_GAIN, change) : Math.max(0, speed - change);
    /* he has stopped: it still rolls up to its place, but never backs */
    if (short > 1) pace = Math.max(pace, 3);
    /* while he rolls it aims on past its place, or it would brake for it */
    if (speed > 1) ahead += CONTAIN_LOOK;
    return { x: pp.x + f.x * ahead - f.z * right, z: pp.z + f.z * ahead + f.x * right,
      speed: pace };
  }

  /* Stopping is giving up only once he stays stopped, or cannot go. */
  function contained(pp) {
    if (stillSince !== null && time - stillSince >= GIVEN_UP) return true;
    var f = playerForward(), ahead = false;
    var near = cruisers.concat(roadblocks).filter(function (v) {
      if (v.dead || v.officerDown || Math.hypot(v.x - pp.x, v.z - pp.z) > BOXED) return false;
      if (fromPlayer(v, pp, f).ahead > 3) ahead = true;
      return true;
    });
    return ahead && near.length > 1;
  }

  /* Off-road entry has a 2 m hysteresis band. Once direct, a cruiser
     stays in that mode until it has eased back onto a validated edge. */
  function updateDirectModes(pp) {
    if (!cruisers.length) return;
    if (!RC.world || typeof RC.world.nearestRoad !== 'function') return;
    var nr = RC.world.nearestRoad(pp);
    if (!nr) return;
    var limit = onFoot() ? OFF_ROAD_FOOT : OFF_ROAD;
    var foot = onFoot();
    shareOut(pp);
    for (var i = 0; i < cruisers.length; i++) {
      var v = cruisers[i];
      if (v.dead) continue;
      if (v.skid) continue;          /* sliding from a crash: nobody steers it */
      /* No driver at the wheel. Keep traffic from advancing the car
         along its old lane while its officer is on the street. */
      if (v.officerOut || v.officerDown) {
        if (!v.directPursuit) attachDirect(v);
        v.speed = 0;
        continue;
      }
      if (v.role) {
        if (v.pass) endPass(v);
        if (!v.directPursuit) attachDirect(v);
        v.directMode = 'intercept';
        v.directRejoinDir = 0;
        v.directRejoinEdge = '';
        v.takedownEnd = null;
        v.onRoute = false;
        v.directDetour = null;
        continue;
      }
      /* called off: back to its lane, or it pulls up where it is */
      if (v.standDown) {
        if (v.pass) endPass(v);
        if (v.directPursuit && !detachDirect(v, RC.world.nearestRoad(v), v.dir)) v.speed = 0;
        continue;
      }
      if (v.pass) continue;          /* on its way round something */
      /* a takedown attempt owns its cruiser's mode until it ends */
      if (v.directMode === 'ram' || v.directMode === 'pit') continue;
      /* one car inspects the last sighting; the others try the ways out */
      if (searching && searchGoal(v, pp, i) !== pp) {
        v.onRoute = false;
        v.cut = v.route = null;
        if (v.directPursuit && v.directMode !== 'return') {
          v.takedownEnd = time;
          v.directMode = 'return';
        }
        continue;
      }
      findRoute(v, pp);
      var wx = v.x - pp.x, wz = v.z - pp.z;
      var d2 = wx * wx + wz * wz;
      var off, farOffroad = false, visible = false, nearArrest = false;
      if (foot) {
        /* close to a walker the cruiser leaves its lane, on the road too */
        off = RC.policeDispatch.leaveRoad(v, pp, nr, limit, FOOT_DIRECT, DRIVE_DIRECT);
      } else {
        /* Use a clear approach from the verge, out of a queue or
           from a wrong-way leg. Keep sight of the driver through
           the pass instead of turning back to the nearest street. */
        var wrongWay = wx * v.fx + wz * v.fz > 5;
        var queued = v.speed < 3 && v.passCap == null && !v.pass &&
          (v.overtake || v.sirenStopSpeed != null);
        var bypass = !v.directPursuit && d2 > 144 && (wrongWay || queued);
        var pursuing = v.directPursuit && v.directMode === 'intercept';
        var closedEnd = v.edge !== v.myEdge && nr.edge && (nr.edge[0] === 'H1' || nr.edge[1] === 'H5');
        visible = (nr.dist > VERGE_RD || bypass || pursuing || closedEnd) &&
          d2 < DIRECT_DETOUR_RANGE * DIRECT_DETOUR_RANGE &&
          directSegClear(v.x, v.z, pp.x, pp.z);
        /* also from the piece of road beside him: a player who waits deep
           in a field is out of range of every road, but not out of reach */
        var ex = v.x - nr.point.x, ez = v.z - nr.point.z;
        var nearOffroad = nr.dist > limit &&
          (d2 < DRIVE_DIRECT * DRIVE_DIRECT ||
           ex * ex + ez * ez < DRIVE_DIRECT * DRIVE_DIRECT);
        /* alongside on the verge: close cruisers commit to intercept
           instead of driving past (wider keep range once direct, so a
           faster player does not make them flap on and off the road) */
        var vergeRange = v.directPursuit ? VERGE_DIRECT * 1.5 : VERGE_DIRECT;
        var nearVerge = nr.dist > VERGE_RD && nr.dist <= limit &&
          d2 < vergeRange * vergeRange;
        /* Graph following can stall outside catch range. A slow player
           on the road also gets the direct final arrest approach. */
        nearArrest = catchable() && d2 < ARREST_DIRECT * ARREST_DIRECT;
        off = nearOffroad || nearVerge || nearArrest || visible;
        /* Hand back only once travelling in the correct lane on the
           player's road, with room to resume normal pursuit. */
        if (pursuing && visible && !nearArrest && nr.dist <= VERGE_RD &&
            nr.tangent && nr.edge && v.speed > 3) {
          var road = RC.world.nearestRoad(v);
          var t = nr.tangent;
          var dir = wx * t.x + wz * t.z < 0 ? 1 : -1;
          if (road && road.edge && road.edge[0] === nr.edge[0] &&
              road.edge[1] === nr.edge[1] &&
              (v.fx * t.x + v.fz * t.z) * dir > DIRECT_ALIGN &&
              Math.abs((-(v.x - road.point.x) * t.z +
                (v.z - road.point.z) * t.x) * dir - LANE) < DIRECT_REJOIN &&
              directPathClear(v, Math.atan2(-v.fx, -v.fz), 6) &&
              detachDirect(v, road, dir)) continue;
        }
        var keep = nr.dist + DRIVE_DIRECT * 1.4;
        /* the way round to a gate may lead away from the player first,
           and past it he can still be a whole field away */
        farOffroad = nr.dist > limit && d2 > keep * keep &&
          !(time < (v.directRouteT || 0));
      }
      /* on its way to cut him off, until he comes close; and round by its
         route where something stands between them */
      if (v.cut && d2 > CUT_LEAVE * CUT_LEAVE) off = false;
      else if (v.route && !visible && !nearArrest) off = false;
      if (!off && followRoute(v, pp)) continue;
      v.onRoute = false;
      if (!v.directPursuit) {
        if (off) attachDirect(v);
      } else if (off) {
        v.directMode = 'intercept';
        v.directRejoinDir = 0;
        v.directRejoinEdge = '';
      } else if (farOffroad || nr.dist < limit - 2) {
        /* sight lost: bound the slow way back like after a takedown */
        if (v.directMode !== 'return') v.takedownEnd = time;
        v.directMode = 'return';
      }
    }
  }

  /* Break off a takedown attempt: the cruiser eases back to the graph
     (or hands the player to the ordinary regimes) and sits out its
     cooldown. */
  function endTakedown(v, mode) {
    v.directMode = mode;
    v.takedownT = 0;
    v.ramContactT = 0;
    v.takedownEnd = time;
    v.ramUntil = time + TAKEDOWN_COOLDOWN;
    takedownTimer = TAKEDOWN_GAP;
  }

  /* Takedown attempts at the top star level. One cruiser at a time
     leaves the graph to ram the player from behind or steer into his
     rear quarter; the attempt owns the cruiser's direct mode until it
     ends, so updateDirectModes leaves such cruisers alone. Ends once
     the hit has landed, on timeout, on a slowed or escaped player, or
     when the player leaves the road or the stars drop. */
  function updateTakedowns(dt, pp) {
    if (takedownTimer > 0) takedownTimer -= dt;
    var running = state.wanted >= TAKEDOWN_STARS && !searching && !onFoot() && !!pp;
    var nr = running && RC.world && typeof RC.world.nearestRoad === 'function' ?
      RC.world.nearestRoad(pp) : null;
    var onRoad = !!(running && nr && nr.dist <= OFF_ROAD);
    var slow = running && playerSpeed() * 3.6 <= CATCH_KMH;
    var pf = running ? playerForward() : null;
    var busy = false;
    for (var i = 0; i < cruisers.length; i++) {
      var v = cruisers[i];
      if (v.dead || v.skid || v.directMode !== 'ram') continue;
      busy = true;
      var rx = v.x - pp.x, rz = v.z - pp.z;
      var pd = Math.sqrt(rx * rx + rz * rz);
      v.takedownT = (v.takedownT || 0) + dt;
            /* the hit counts once the cars are actually touching: the player
         car's contact flag with the cruiser this close, sustained for
         the push time — a center distance alone never reaches, the
         contact push-out holds the cars apart */
      var touching = !!(RC.car && RC.car.state && RC.car.state.contact) && pd <= RAM_CONTACT_PD;
      v.ramContactT = touching ? (v.ramContactT || 0) + dt : 0;
      if (!onRoad || slow) endTakedown(v, 'return');
      else if (v.ramContactT >= RAM_PUSH_TIME || pd <= RAM_DEEP_PD) endTakedown(v, 'return');
      else if (v.takedownT >= RAM_TIME) endTakedown(v, 'return');
      else if (pd > RAM_RANGE * 1.6) endTakedown(v, 'return');
    }
    /* A cruiser whose attempt ended eases back to the graph in return
       mode, but that mode caps its speed and can stall against
       roadside furniture while the player drives on: bound the
       handback and put the cruiser back on the graph by force. */
    for (var j = 0; j < cruisers.length; j++) {
      var r = cruisers[j];
      if (r.dead || typeof r.takedownEnd !== 'number') continue;
      if (r.skid) continue;
      if (!r.directPursuit || r.directMode !== 'return') { r.takedownEnd = null; continue; }
      if (time - r.takedownEnd < TAKEDOWN_RETURN_MAX) continue;
      var rnr = RC.world && typeof RC.world.nearestRoad === 'function' ?
        RC.world.nearestRoad(r) : null;
      var rdir = 1;
      if (rnr && rnr.tangent) {
        var facing = r.fx * rnr.tangent.x + r.fz * rnr.tangent.z;
        rdir = facing >= 0 ? 1 : -1;
        /* still turning towards the road: let it finish on its wheels */
        if (Math.abs(facing) < Math.cos(RETURN_FACING) &&
            time - r.takedownEnd < RETURN_GIVE_UP) continue;
      }
      if (detachDirect(r, rnr, rdir)) r.takedownEnd = null;
      else r.takedownEnd = time;   /* no eligible edge here: try again later */
    }
    /* The one hook of pursuit-pit.js: it chooses, judges and drives its own. */
    if (!busy && RC.pursuitPit && RC.pursuitPit.update(dt, {
      time: time, car: RC.car.state, cruisers: cruisers,
      allowed: onRoad && !containing && (RC.pursuitPit.phase !== '' || takedownTimer <= 0),
      clear: function (x, z, v) {
        return !directStaticHit(x, z) && !directMovingHit(x, z, v) && !(RC.stingers && RC.stingers.around(v));
      },
      begin: function (v) { attachDirect(v); v.takedownEnd = null; },
      end: function (v, struck) {
        endTakedown(v, 'return');
        /* a miss is tried again soon, by whoever is best placed */
        if (!struck) { v.ramUntil = time + 3; takedownTimer = 2; }
      }
    })) return;
    /* no bumper attacks on a driver who is slowing down */
    if (busy || !onRoad || slow || containing || takedownTimer > 0) return;
    if (playerSpeed() < TAKEDOWN_MIN_SPEED) return;
    /* the closest cruiser behind him goes in for a straight ram */
    var best = null, bestD = Infinity;
    for (var k = 0; k < cruisers.length; k++) {
      var c = cruisers[k];
      if (c.dead || c.skid || c.officerOut || c.officerDown || (c.directPursuit && c.directMode !== 'intercept')) continue;
      if (typeof c.ramUntil === 'number' && time < c.ramUntil) continue;
      var dx = c.x - pp.x, dz = c.z - pp.z;
      var d = Math.sqrt(dx * dx + dz * dz);
      if (d > RAM_RANGE || d < RAM_CONTACT_PD) continue;
      var behind = -(dx * pf.x + dz * pf.z);
      var lat = dx * -pf.z + dz * pf.x;
      if (c.fx * pf.x + c.fz * pf.z <= 0.3) continue;
      if (behind <= 2 || behind > RAM_RANGE || Math.abs(lat) > RAM_LAT) continue;
      if (d < bestD) { bestD = d; best = c; }
    }
    if (!best) return;
    attachDirect(best);
    best.directMode = 'ram';
    best.takedownT = 0;
    best.policeHitDone = false;   /* the car module latches the first-touch hit */
    best.takedownEnd = null;
    takedownTimer = TAKEDOWN_GAP;
  }

  function directEdgeEligible(e) {
    return !!(e && e.class !== 'ramp' && nodes[e.a] && nodes[e.b] &&
      e.a !== 'H1' && e.b !== 'H1' && e.a !== 'H5' && e.b !== 'H5');
  }

  function directRejoinEdgeFor(v, nr) {
    if (!nr || !nr.edge || !nr.point) return null;
    var e = findEdge(nr.edge[0], nr.edge[1]);
    if (!directEdgeEligible(e)) return null;
    if (Math.abs(v.z) >= BARRIER_Z || Math.abs(nr.point.z) >= BARRIER_Z) return null;
    return e;
  }

  /* A ramp or closed-end edge cannot take the graph handback. Aim at
     the nearest usable road projection instead of following that edge. */
  function directReturnFallback(pp) {
    if (!pp || !edges || !nodes) return null;
    var best = null, bestD = Infinity;
    for (var i = 0; i < edges.length; i++) {
      var e = edges[i];
      if (!directEdgeEligible(e)) continue;
      var A = nodes[e.a], B = nodes[e.b];
      var dx = B.x - A.x, dz = B.z - A.z;
      var len2 = dx * dx + dz * dz;
      if (!len2) continue;
      var t = ((pp.x - A.x) * dx + (pp.z - A.z) * dz) / len2;
      t = clampDirect(t, 0, 1);
      var x = A.x + dx * t, z = A.z + dz * t;
      if (Math.abs(z) >= BARRIER_Z) continue;
      var d = (pp.x - x) * (pp.x - x) + (pp.z - z) * (pp.z - z);
      if (d < bestD) { bestD = d; best = { x: x, z: z }; }
    }
    return best;
  }

  function detachDirect(v, nr, dir) {
    var e = directRejoinEdgeFor(v, nr);
    if (!e) return false;
    var len = edgeLen(e);
    var fromA = clampDirect(nr.t * len, 0, len);
    var A = nodes[e.a], B = nodes[e.b];
    var ux = (B.x - A.x) / len, uz = (B.z - A.z) / len;
    var fx = ux * dir, fz = uz * dir;
    var rx = -fz, rz = fx;
    var centerX = A.x + ux * fromA, centerZ = A.z + uz * fromA;
    var offset = (v.x - centerX) * rx + (v.z - centerZ) * rz;
    var currentH = v.mesh ? v.mesh.rotation.y : Math.atan2(-v.fx, -v.fz);
    var roadH = Math.atan2(-fx, -fz);
    v.edge = e;
    v.dir = dir;
    v.progress = dir > 0 ? fromA : len - fromA;
    v.myEdge = e;
    /* Keep the current offset and let traffic ease it into the lane. */
    v.swerve = offset - LANE;
    v.swerveTarget = 0;
    /* Steer with at most the angle a siren car may use; a car standing
       across the road eases the rest of its turn as a knock does, or
       the steep nose would drive it far off the road. */
    var nose = angleDirect(roadH - currentH);
    v.steerYaw = clampDirect(nose, -0.42, 0.42);
    v.knockYaw = v.steerYaw - nose;
    v.handbackYaw = v.knockYaw !== 0;
    v.gear = 1;
    v.wheelAngle = 0;
    v.directPursuit = false;
    v.directRejoinDir = 0;
    v.directRejoinEdge = '';
    v.directDetour = null;
    v.directRoadDist = 0;
    v.directRoadClass = null;
    v.prevYaw = null;
    v.turn = null;
    if (v.mesh) {
      v.mesh.rotation.x = 0;
      v.mesh.rotation.z = 0;
    }
    return true;
  }

  /* Turn the rest of a steep handback out as the cruiser rolls. */
  function easeHandbacks(dt) {
    for (var i = 0; i < cruisers.length; i++) {
      var v = cruisers[i];
      if (v.skid || !v.handbackYaw) continue;
      var step = (v.speed || 0) * dt / TURN_RADIUS;
      var y = v.knockYaw || 0;
      v.knockYaw = Math.abs(y) <= step ? 0 : y - Math.sign(y) * step;
      v.handbackYaw = v.knockYaw !== 0;
    }
  }

  function driveDirect(v, dt, pp, target) {
    if (v.directMode === 'pit' && RC.pursuitPit) return RC.pursuitPit.drive(v, dt);
    var nr = RC.world && typeof RC.world.nearestRoad === 'function' ?
      RC.world.nearestRoad(v) : null;
    if (v.backOn && (time > v.backOn.until || v.directMode !== 'return')) v.backOn = null;
    if (v.backOn) nr = placeOn(v.backOn.edge, v);
    v.directRoadDist = nr ? nr.dist : 0;
    v.directRoadClass = nr && nr['class'] ? nr['class'] : v.edge.class;
    var targetX = pp.x, targetZ = pp.z, dir = 1, align = 0, signed = 0;
    var rejoinEdge = v.directMode === 'return' ? directRejoinEdgeFor(v, nr) : null;
    if (v.directMode === 'return' && rejoinEdge && nr.tangent) {
      var tangent = nr.tangent;
      var edgeId = nr.edge[0] + '|' + nr.edge[1];
      if (v.directRejoinEdge !== edgeId || !v.directRejoinDir) {
        v.directRejoinEdge = edgeId;
        v.directRejoinDir = v.backOn ? v.backOn.dir :
          (v.fx * tangent.x + v.fz * tangent.z) >= 0 ? 1 : -1;
      }
      /* Past the end of the road the aim point would lie farther out: turn round, or the car stops there for good. */
      if (v.backOn) { /* it goes the way it was sent */ } else if (v.directRejoinDir > 0 ? nr.t >= 0.999 : nr.t <= 0.001) {
        v.directRejoinDir = -v.directRejoinDir;
      }
      dir = v.directRejoinDir;
      var rightX = -tangent.z * dir, rightZ = tangent.x * dir;
      signed = (v.x - nr.point.x) * rightX + (v.z - nr.point.z) * rightZ;
      /* Aim along the road in its right lane, not at the centerline:
         placeImmediate() uses that same side when traffic resumes. */
      targetX = nr.point.x + rightX * LANE + tangent.x * dir * 8;
      targetZ = nr.point.z + rightZ * LANE + tangent.z * dir * 8;
      align = (v.fx * tangent.x + v.fz * tangent.z) * dir;
    } else if (v.directMode === 'return') {
      var fallback = directReturnFallback(pp);
      if (fallback) { targetX = fallback.x; targetZ = fallback.z; }
      v.directRejoinDir = 0;
      v.directRejoinEdge = '';
    }
    var following = v.directMode === 'intercept' && v.onRoute && v.route;
    var place = v.directMode === 'intercept' && v.role ? containPlace(v, pp) : null;
    if (place) {
      targetX = place.x;
      targetZ = place.z;
      v.directDetour = null;
    } else if (following) {
      var way = routeAim(v);
      targetX = way.x;
      targetZ = way.z;
      v.directDetour = null;
    } else if (v.directMode === 'intercept') {
      updateDirectDetour(v, pp, dt);
      var dpts = v.directDetour && v.directDetour.pts;
      if (dpts && dpts.length) {
        var wp = dpts[0];
        var wdx = wp.x - v.x, wdz = wp.z - v.z;
        if (wdx * wdx + wdz * wdz < 16) { dpts.shift(); wp = dpts[0]; }
        if (wp) { targetX = wp.x; targetZ = wp.z; }
      } else if (!onFoot() && playerSpeed() > 3) {
        /* cut him off instead of running after him */
        var lead = playerSpeed() * Math.min(LEAD_TIME,
          Math.sqrt((pp.x - v.x) * (pp.x - v.x) + (pp.z - v.z) * (pp.z - v.z)) / 25);
        var ahead = playerForward();
        /* beside him where another one is behind him already */
        var beside = (v.flank || 0) * FLANK_SIDE;
        targetX += ahead.x * lead - ahead.z * beside;
        targetZ += ahead.z * lead + ahead.x * beside;
      }
    } else if (v.directDetour) {
      v.directDetour = null;   /* only intercept mode detours */
    }
    var miss = RC.stingers && RC.stingers.around(v);
    if (miss) { targetX = miss.x; targetZ = miss.z; }
    var dx = targetX - v.x, dz = targetZ - v.z;
    var targetDistance = Math.sqrt(dx * dx + dz * dz);
    var current = Math.atan2(-v.fx, -v.fz);
    var desired = targetDistance > 0.01 ? Math.atan2(-dx, -dz) : current;
    var fi = Math.max(0, Math.min(FOLLOW_GAP.length - 1, state.wanted - 1));
    /* Stop just inside catch range; stopping on the boundary itself
       would leave checkBusted waiting forever. */
    var stopGap = v.directMode !== 'intercept' ? 0 :
      catchable() ? Math.max(0, CATCH_RADIUS - 1) : FOLLOW_GAP[fi];
    var toWaypoint = !!(v.directDetour && v.directDetour.pts.length);
    if (time >= (v.planT || 0)) {
      v.planT = time + PLAN_EVERY;
      v.move = time < (v.shuffleRest || 0) ? null : chooseMove(v, pp, targetX, targetZ,
        v.directMode === 'ram' ? RAM_STOP : v.directMode === 'return' ? 0.5 : place ? 0.6 : toWaypoint || following ? 3 : stopGap);
    }
    var move = v.move, free = moveLeft(v);
    var targetSpeed = v.directMode === 'ram' ? Math.min(target, playerSpeed() + RAM_CLOSING) :
      v.directMode === 'return' || onFoot() || v.directDetour ? Math.min(target, 12) :
        Math.min(target * CATCH_UP, 22);
    if (!move) targetSpeed = 0;
    if (following && v.cut) {
      /* there before him: stand across his way out */
      var cx = v.cut.x - v.x, cz = v.cut.z - v.z;
      targetSpeed = Math.min(targetSpeed, Math.sqrt(1.4 * DIRECT_BRAKE *
        Math.max(0, Math.sqrt(cx * cx + cz * cz) - CUT_STOP)));
    }
    if (place) {
      if (move) targetSpeed = Math.min(place.speed, Math.max(target * CATCH_UP, 3), 22);
    } else if (v.directMode === 'intercept') {
      var playerDistance = Math.sqrt((pp.x - v.x) * (pp.x - v.x) +
        (pp.z - v.z) * (pp.z - v.z));
      /* Backup approaches a staging distance, then holds with the
         other officers. Never drive into arrest range under fire. */
      if (playerDistance <= 17) v.inbound = false;
      if (time < threatUntil) stopGap = Math.max(stopGap, v.inbound ? 16 : playerDistance);
      /* a driver who is pulling away leaves that much more room */
      var away = 0;
      /* the others leave the one at his quarter room, and close in after */
      if (RC.pursuitPit && RC.pursuitPit.phase) stopGap = Math.max(stopGap, 14);
      if (!onFoot() && playerDistance > 0.1) {
        var pv = playerForward();
        away = Math.max(0, (RC.car.state.speed < 0 ? -1 : 1) * playerSpeed() *
          (pv.x * (pp.x - v.x) + pv.z * (pp.z - v.z)) / playerDistance);
      }
      /* start braking early enough to stop with the tyres it has */
      targetSpeed = Math.min(targetSpeed,
        away + Math.sqrt(1.6 * DIRECT_BRAKE * Math.max(0, playerDistance - stopGap)));
      if (playerDistance < stopGap + FOLLOW_TAPER) {
        var taperSpeed = away + Math.max(0, (playerDistance - stopGap) * 1.5);
        if (onFoot() && playerSpeed() > 0.5) {
          /* a cruiser outruns a runner: keep closing to catch radius */
          taperSpeed = Math.max(taperSpeed, playerSpeed() + 2);
        }
        targetSpeed = Math.min(targetSpeed, taperSpeed);
      }
    } else if (rejoinEdge) {
      targetSpeed = Math.min(targetSpeed, Math.abs(LANE - signed) * 1.5 + 1);
      if (move) targetSpeed = Math.max(targetSpeed, RETURN_SPEED);
    }
    /* a detour turn has to fit through gate mouths: slow for sharp ones */
    if (v.directDetour && v.directDetour.pts.length &&
        Math.abs(angleDirect(desired - current)) > 0.5) {
      targetSpeed = Math.min(targetSpeed, 6);
    }
    /* Only incoming backup moves to its staging point under fire. */
    if (time < threatUntil) {
      targetSpeed = v.inbound && v.directMode === 'intercept' ? Math.min(targetSpeed, 7) : 0;
    }
    var steer = v.wheelAngle || 0, back = (v.gear || 1) < 0;
    if (move) {
      /* stop first, then change direction; turn the wheel meanwhile */
      if (targetSpeed > 0 && move.gear !== (v.gear || 1)) {
        if (v.speed < 0.1) {
          v.gear = move.gear;
          back = v.gear < 0;
          countShuffle(v);
        } else targetSpeed = 0;
      }
      if (targetSpeed > 0) {
        steer += clampDirect(move.steer - steer, -STEER_RATE * dt, STEER_RATE * dt);
        v.wheelAngle = steer;
        /* in a tight turn the wheels are set before it rolls */
        if (v.turnPlan && Math.abs(move.steer - steer) > 0.02 && v.speed < 0.5) targetSpeed = 0;
      }
      /* slow enough for the bend that leads through the target */
      var side = Math.abs(angleDirect(desired - current));
      var bend = side > 1.4 ? 1.3 * TURN_RADIUS :
        Math.max(1.3 * TURN_RADIUS, targetDistance / (2 * Math.sin(Math.max(0.01, side))));
      targetSpeed = Math.min(targetSpeed, Math.sqrt(SIDE_GRIP * bend),
        Math.sqrt(1.8 * DIRECT_BRAKE * free) + 0.1,
        Math.sqrt(SIDE_GRIP * WHEELBASE / Math.max(0.01, Math.abs(Math.tan(move.steer)))));
      if (back) targetSpeed = Math.min(targetSpeed, BACK_SPEED);
    }
    var tyres = RC.models.wheelDamage.effects(v.mesh);
    if (tyres) {
      steer = steer * tyres.steer - tyres.pull;    /* positive steering here turns left */
    }
    /* what it still rolls this frame however hard it brakes: coming
       close to something never stops it dead, hitting it does */
    var rolling = Math.max(0, v.speed - DIRECT_BRAKE * dt) * dt;
    v.speed = RC.aiVehicleDamage.speed(v.mesh, v.speed, targetSpeed, DIRECT_ACCEL, DIRECT_BRAKE, dt, tyres);
    var step = v.speed * dt;
    if (v.directMode === 'ram') {
      var pdRam = Math.sqrt((pp.x - v.x) * (pp.x - v.x) + (pp.z - v.z) * (pp.z - v.z));
      step = Math.min(step, Math.max(0, pdRam - RAM_STOP));
    } else if (v.directMode === 'intercept') {
      var pd = Math.sqrt((pp.x - v.x) * (pp.x - v.x) +
        (pp.z - v.z) * (pp.z - v.z));
      /* a place in the roadblock is nearer than that, beside him */
      if (!back && !place) step = Math.min(step, Math.max(0, pd - stopGap));
    } else if (rejoinEdge && targetDistance > 0.5) {
      step = Math.min(step, Math.max(0, targetDistance - 0.5));
    }
    if (move) step = Math.min(step, free);
    step = Math.max(step, rolling);
    if (step > 0) {
      var from = { x: v.x, z: v.z, h: current };
      var to = roll(from, back ? -step : step, steer);
      var room = v.around ? poseRoom(v.around, to.x, to.z, to.h, back) : 0;
      /* plans keep BODY_GAP; the wheels stray a little from them */
      if ((room < -0.7 * BODY_GAP && room < poseRoom(v.around, v.x, v.z, current, back) - 0.0005) ||
          (v.directMode === 'intercept' && closingOnTraffic(v, to))) {
        /* the wheels are not round yet, or something came: brake. What
           it cannot stop short of, the collision sweep answers. */
        step = rolling;
        v.planT = 0;
        v.turnPlan = null;
        v.turnPlanT = Math.min(v.turnPlanT || 0, time + 0.3);
        to = roll(from, back ? -step : step, steer);
      }
      /* nothing sweeps a man on foot: it stops against him */
      if (onFoot() && Math.hypot(to.x - pp.x, to.z - pp.z) < 2.6 &&
          Math.hypot(to.x - pp.x, to.z - pp.z) < Math.hypot(v.x - pp.x, v.z - pp.z)) step = 0;
      if (step > 0) {
        v.x = to.x;
        v.z = to.z;
        if (move) move.rolled = (move.rolled || 0) + step;
        v.fx = -Math.sin(to.h);
        v.fz = -Math.cos(to.h);
        if (v.mesh) {
          v.mesh.position.set(v.x, 0, v.z);
          v.mesh.rotation.y = to.h + (v.knockYaw || 0);
        }
      }
    }
    if (step < v.speed * dt) v.speed = step / dt;
    if (v.directMode === 'return' && rejoinEdge && nr.dist <= LANE + DIRECT_REJOIN &&
        signed > LANE - DIRECT_REJOIN && align > DIRECT_ALIGN) {
      if (directPathClear(v, Math.atan2(-v.fx, -v.fz), 3)) {
        detachDirect(v, nr, dir);
      }
    }
  }

  /* Lane driving (including passes and recovery) and free steering
     both propose a pose. An emergency stop beside a barricade must
     still take the distance the tyres need to shed the old speed. */
  function driveCruiser(v, dt, drive, pp, target) {
    var x = v.x, z = v.z, h = v.mesh.rotation.y;
    var speed = v.directPursuit ? v.speed : Math.max(v.speed, v.pursuitReal || 0);
    var sign = v.gear < 0 ? -1 : 1;
    drive(v, dt, pp, target);
    if (v.dead || v.skid) return;
    var roll = Math.max(0, speed - DIRECT_BRAKE * dt);
    var fx = -Math.sin(h) * sign, fz = -Math.cos(h) * sign;
    var forward = (v.x - x) * fx + (v.z - z) * fz;
    var missing = roll * dt - forward;
    if (roll > 0 && missing > 0.001 && v.speed < roll && roadblocks.some(function (b) {
      var dx = b.x - x, dz = b.z - z, ahead = dx * fx + dz * fz;
      return ahead > 0 && ahead < 6 + speed * speed / (2 * DIRECT_BRAKE) &&
        Math.abs(dz * fx - dx * fz) < laneRoom(v, b);
    })) {
      v.speed = roll;
    } else missing = 0;
    RC.car.sweepCruiser(v, x, z, h, dt, fx * missing, fz * missing);
  }

  function driveDirectCruisers(dt, pp, target) {
    for (var i = 0; i < cruisers.length; i++) {
      var v = cruisers[i];
      if (v.dead || !v.directPursuit) continue;
      if (!v.officerOut && !v.officerDown && !v.skid && !v.standDown) {
        driveCruiser(v, dt, driveDirect, pp, target);
      }
      if (RC.traffic && typeof RC.traffic.finishDirectVehicle === 'function') {
        RC.traffic.finishDirectVehicle(v, dt);
      }
    }
  }

  function edgeTowardPoint(from, pp) {
    /* Already at the player's node: take the edge that stays closest. */
    var list = incident[from] || [];
    var pick = null, pickD = Infinity;
    for (var i = 0; i < list.length; i++) {
      var e = edges[list[i]];
      var other = e.a === from ? e.b : e.a;
      if (other === 'H1' || other === 'H5') continue;
      if (e.oneWay && e.a !== from) continue;
      var on = nodes[other];
      if (!on || !pp) continue;
      var dx = on.x - pp.x, dz = on.z - pp.z;
      var d = dx * dx + dz * dz;
      if (d < pickD) { pickD = d; pick = e; }
    }
    if (!pick) return null;
    return { edge: pick, dir: pick.a === from ? 1 : -1 };
  }

  function nextEdgeToward(from, target, pp) {
    if (from === target) return edgeTowardPoint(from, pp);
    var prev = {};
    var seen = {};
    seen[from] = true;
    var queue = [from];
    var found = false;
    while (queue.length && !found) {
      var cur = queue.shift();
      var list = incident[cur] || [];
      for (var i = 0; i < list.length; i++) {
        var e = edges[list[i]];
        var other = e.a === cur ? e.b : e.a;
        if (other === 'H1' || other === 'H5') continue;
        if (e.oneWay && e.a !== cur) continue;
        if (seen[other]) continue;
        seen[other] = true;
        prev[other] = { from: cur, edge: e, dir: e.a === cur ? 1 : -1 };
        if (other === target) { found = true; break; }
        queue.push(other);
      }
    }
    if (!seen[target]) return null;
    var step = prev[target];
    var node = target;
    while (step && step.from !== from) {
      node = step.from;
      step = prev[node];
    }
    if (!step) return null;
    return { edge: step.edge, dir: step.dir };
  }

  /* Back along the road it came by: turn round on the wheels, in as many
     moves as the street needs, and then follow the lane again. */
  function turnBack(v, edge, dir) {
    if (v.mesh && typeof v.arriveH === 'number') v.mesh.rotation.y = v.arriveH - (v.steerYaw || 0);
    v.handbackYaw = false;
    attachDirect(v);
    v.edge = v.myEdge = edge;
    v.directMode = 'return';
    v.takedownEnd = time;
    v.backOn = { edge: edge, dir: dir, until: time + RETURN_GIVE_UP };
  }

  /* The place on one road beside a point, as nearestRoad gives it. */
  function placeOn(e, p) {
    var A = nodes[e.a], B = nodes[e.b], len = edgeLen(e);
    var tx = (B.x - A.x) / len, tz = (B.z - A.z) / len;
    var t = clampDirect(((p.x - A.x) * tx + (p.z - A.z) * tz) / len, 0, 1);
    var x = A.x + tx * t * len, z = A.z + tz * t * len;
    return { edge: [e.a, e.b], 'class': e['class'], t: t, point: { x: x, z: z },
      tangent: { x: tx, z: tz }, dist: Math.sqrt((p.x - x) * (p.x - x) + (p.z - z) * (p.z - z)) };
  }

  /* Traffic moves the cruisers and picks a random edge at each node;
     after each arrival we re-point them along the shortest path to the
     player, so the chase follows the road graph toward them. The
     re-point goes through traffic's redirectTurn, which rebuilds the
     corner curve from the current pose — the cruiser drives the turn
     instead of snapping to the new edge. */
  function searchGoal(v, spot, i) {
    return RC.policeSearch.next(v, { nodes: nodes, spot: spot, stars: state.wanted, index: i, time: time });
  }

  function steerCruisers(pp) {
    var target = nearestNode(pp);
    /* At either end of the player's road take that road. Comparing
       far endpoints favours short side streets over a long straight. */
    var beside = null;
    var nr = !onFoot() && RC.world && typeof RC.world.nearestRoad === 'function' ?
      RC.world.nearestRoad(pp) : null;
    if (nr && nr.edge) {
      beside = findEdge(nr.edge[0], nr.edge[1]);
      if (beside && !directEdgeEligible(beside) && nr.dist <= OFF_ROAD) beside = null;
      if (beside && nr.dist > OFF_ROAD) target = beside.oneWay || nr.t < 0.5 ? beside.a : beside.b;
    }
    if (!target) return;
    for (var i = 0; i < cruisers.length; i++) {
      var v = cruisers[i];
      if (v.dead || v.directPursuit || v.skid || v.pass) continue;
      /* nobody sits waiting in a search: held up, he goes another way */
      if (!searching || v.speed > 0.5 || v.officerOut || !RC.policeSearch.wide()) v.stoodAt = null;
      else if (v.stoodAt == null) v.stoodAt = time;
      else if (time - v.stoodAt > SEARCH_STOOD && !v.edge.oneWay && directEdgeEligible(v.edge)) {
        v.stoodAt = null;
        turnBack(v, v.edge, -v.dir);
        continue;
      }
      if (v.edge === v.myEdge) continue;
      var cameBy = v.myEdge;
      v.myEdge = v.edge;
      var atNode = v.dir > 0 ? v.edge.a : v.edge.b;
      var next = null;
      var led = v.route && RC.pursuitRoute.next(v.route, atNode);
      var goal = pp, goalNode = target, road = beside;
      if (searching) {
        goal = searchGoal(v, pp, i);
        if (goal !== pp) { goalNode = nearestNode(goal); road = null; led = null; }
      }
      if (led) next = led;
      else if (road && atNode === road.a) next = { edge: road, dir: 1 };
      else if (road && atNode === road.b && !road.oneWay) next = { edge: road, dir: -1 };
      else next = nextEdgeToward(atNode, goalNode, goal);
      if (next && next.edge === cameBy && directEdgeEligible(cameBy)) {
        turnBack(v, cameBy, next.dir);
        continue;
      }
      if (next) {
        if (next.edge.a === v.edge.a && next.edge.b === v.edge.b &&
            next.dir === v.dir) {
          /* traffic's own choice already aims at the player — keep its
             edge object so the arrival is not re-triggered every frame */
          v.myEdge = v.edge;
          continue;
        }
        v.myEdge = next.edge;
        if (RC.traffic && typeof RC.traffic.redirectTurn === 'function') {
          RC.traffic.redirectTurn(v, next.edge, next.dir);
        } else {
          v.edge = next.edge;
          v.dir = next.dir;
          v.progress = 0;
        }
      }
    }
  }

  /* ---- round what stands in the way ---- */

  var PASS_BRAKE = 8;        /* m/s² when the way past closes */
  var PASS_EVERY = 0.25;     /* s between looks at a way past */
  var PASS_SEE = 45;         /* m ahead that a slow vehicle is noticed */
  var PASS_SLOW = 4;         /* m/s: slower than this is in the way */
  var PASS_STOP = 9;         /* m short of it he waits, with room to pull out */
  var PASS_STUCK = 4;        /* s stood too close: traffic's way, which backs up */
  var PASS_WAIT = 15;        /* s without a gap before he looks for another way */

  /* Project the full length of a car parked across our lane. */
  function laneRoom(v, o) {
    var box = trafficBox(o), size = v.mesh.userData.size;
    return (size ? size.x / 2 : LEFT_CAR_X) + BODY_GAP +
      box.hx * Math.abs(v.fz * box.cos + v.fx * box.sin) +
      box.hz * Math.abs(v.fx * box.cos - v.fz * box.sin);
  }

  /* The nearest vehicle that holds cruiser v up in its lane, short of the
     player: him it is there to catch, not to drive round. */
  function inTheWay(v, pp) {
    var lists = [RC.traffic.vehicles, RC.traffic.wrecks || [], roadblocks];
    var best = null, bestAhead = PASS_SEE;
    for (var k = 0; k < lists.length; k++) {
      for (var i = 0; i < lists[k].length; i++) {
        var o = lists[k][i];
        if (o === v || (o.dead && !o.wreck) || Math.abs(o.speed || 0) >= PASS_SLOW) continue;
        var ox = o.x - v.x, oz = o.z - v.z;
        var ahead = ox * v.fx + oz * v.fz;
        var side = ox * -v.fz + oz * v.fx + (v.swerve || 0);
        if (ahead > 0 && ahead < bestAhead && Math.abs(side) < laneRoom(v, o)) {
          best = o; bestAhead = ahead;
        }
      }
    }
    var px = pp.x - v.x, pz = pp.z - v.z;
    return best && px * px + pz * pz > (bestAhead + 6) * (bestAhead + 6) ? best : null;
  }

  function onwardEdge(v) {
    var end = v.dir > 0 ? v.edge.b : v.edge.a;
    return (v.route && RC.pursuitRoute.next(v.route, end)) || null;
  }

  function endPass(v) {
    v.pass = v.pursuitDrive = null;
    v.passCap = null;
    v.passStood = 0;
  }

  /* A van can pull onto the planned line between looks. Check the
     braking distance every frame, including the bend back into lane.
     Stop short of the first unsafe segment even under full braking. */
  function passRoom(v, pass, reach) {
    var pts = pass.plan.points, size = v.mesh.userData.size;
    var list = RC.traffic.vehicles.concat(roadblocks), room = Infinity;
    for (var i = 0; i < list.length; i++) {
      var o = list[i];
      if (o === v || o.dead || !o.mesh || Math.abs(o.speed || 0) >= PASS_SLOW ||
          Math.hypot(o.x - v.x, o.z - v.z) > reach + 7) continue;
      var box = trafficBox(o);
      var prev = v, dist = 0;
      var gap = carGap(box, v.x, v.z, v.mesh.rotation.y, size);
      for (var j = pass.i; j < pts.length && dist < reach && dist < room; j++) {
        var pt = pts[j], next = carGap(box, pt.x, pt.z, pt.heading, size);
        if (next < 0.08 && next < gap) {
          room = dist;
          break;
        }
        dist += Math.hypot(pt.x - prev.x, pt.z - prev.z);
        prev = pt;
        gap = next;
      }
    }
    return room;
  }

  /* One frame along the plan: the same line until it is done, slowing on it
     while somebody has come into it. Called by traffic in place of its own
     driving. */
  function drivePass(v, dt) {
    var pass = v.pass;
    if (!pass) return false;
    var pts = pass.plan.points;
    var p = pts[pass.i];
    var before = v.speed;
    var want = pass.blocked ? 0 : Math.max(p.speed, 1);
    var wheels = RC.models.wheelDamage.effects(v.mesh);
    var brake = PASS_BRAKE * (wheels ? wheels.brake : 1);
    v.speed = RC.aiVehicleDamage.speed(v.mesh, v.speed, want, 5, PASS_BRAKE, dt, wheels);
    var room = passRoom(v, pass, v.speed * dt + v.speed * v.speed / (2 * brake) + 2);
    if (room < Infinity) {
      /* Leave room for this step plus the stopping distance. */
      var dv = brake * dt;
      var safe = Math.sqrt(2 * brake * room + dv * dv) - dv;
      v.speed = Math.min(v.speed, Math.max(before - dv, safe));
      if (!room) pass.blocked = true;
    }
    var go = v.speed * dt;
    while (go > 0 && pass.i < pts.length - 1) {
      var q = pts[pass.i];
      var dx = q.x - v.x, dz = q.z - v.z, d = Math.sqrt(dx * dx + dz * dz);
      if (d > go) {
        v.x += dx / d * go; v.z += dz / d * go;
        break;
      }
      v.x = q.x; v.z = q.z; go -= d; pass.i++;
    }
    p = pts[pass.i];
    var nodes = RC.world.graph.nodes;
    var from = nodes[v.dir > 0 ? v.edge.a : v.edge.b];
    var to = nodes[v.dir > 0 ? v.edge.b : v.edge.a];
    var len = Math.hypot(to.x - from.x, to.z - from.z);
    var fx = (to.x - from.x) / len, fz = (to.z - from.z) / len;
    var along = (v.x - from.x) * fx + (v.z - from.z) * fz;
    if (along > len && pass.next) {
      v.edge = pass.next.edge; v.dir = pass.next.dir;
      along -= len;
      pass.next = null;
    }
    v.progress = Math.max(0, along);
    v.fx = fx; v.fz = fz;
    var road = Math.atan2(-fx, -fz);
    var yaw = road - p.heading;
    v.steerYaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    v.swerve = -(v.x - from.x) * fz + (v.z - from.z) * fx - 1.75;
    v.mesh.position.set(v.x, 0, v.z);
    v.mesh.rotation.y = road + (v.knockYaw || 0) - v.steerYaw;
    if (pass.i >= pts.length - 1) {
      v.swerve = v.steerYaw = 0;
      endPass(v);
    }
    return true;
  }

  /* A cruiser held up behind a slow or standing vehicle drives round it when
     the whole way out, past and back is clear, and keeps to that line while
     it stays clear. With no way it stops short and looks again. */
  function steerAround(dt, pp, speed) {
    var clear = RC.pursuitClearance;
    if (!clear || !RC.traffic || !RC.world || !RC.world.graph) return;
    for (var i = 0; i < cruisers.length; i++) {
      var v = cruisers[i];
      if (v.dead || v.skid || v.directPursuit || v.officerOut || v.officerDown ||
          !v.mesh.userData.sirenActive || catchable() &&
          Math.hypot(v.x - pp.x, v.z - pp.z) < ARREST_DIRECT) {
        endPass(v);
        continue;
      }
      v.passLook = (v.passLook || 0) - dt;
      if (v.passLook > 0) continue;
      v.passLook = PASS_EVERY;
      var pass = v.pass;
      if (pass) {
        var rest = { ok: true, speed: pass.plan.speed, points: pass.plan.points.slice(pass.i) };
        pass.blocked = !clear.holds(v, rest, { next: pass.next && pass.next.edge });
        if (!pass.blocked) { v.passStood = 0; continue; }
        /* stalled half way for good: traffic's way, which backs up */
        if (v.speed < 0.5 && (v.passStood = (v.passStood || 0) + PASS_EVERY) > PASS_STUCK) {
          endPass(v);
          continue;
        }
      } else if (v.turn || !inTheWay(v, pp) && !(RC.stingers && RC.stingers.ahead(v))) {
        endPass(v);
        continue;
      }
      var next = pass ? pass.next : onwardEdge(v);
      var plan = clear.plan(v, { speed: speed, next: next && next.edge,
        offset: pass ? pass.plan.offset : 0 });
      if (plan.ok && plan.points.length > 1) {
        /* clear straight ahead: traffic drives that */
        if (!pass && Math.abs(plan.offset) < 0.5) { endPass(v); continue; }
        v.pass = { plan: plan, i: 0, next: next, blocked: false };
        v.pursuitDrive = drivePass;
        v.passCap = null;
        v.passStood = 0;
      } else if (!pass) {
        if (v.speed < 0.5) v.passStood = (v.passStood || 0) + PASS_EVERY;
        else if (v.speed > 3) v.passStood = 0;
        v.passCap = plan.gap === Infinity ||
          v.passStood > (plan.gap < PASS_STOP - 2 ? PASS_STUCK : PASS_WAIT) ? null :
          Math.sqrt(2 * 8 * Math.max(0, plan.gap - PASS_STOP));
      }
    }
  }

  /* Pursuit target speed: the road class limit of the player's road
     plus the data margin for the current star level (array indexed by
     stars minus one; a scalar applies to every level). At 1 star the
     margin is 0 — containment; higher stars close on a legal-limit
     driver, and driving faster than limit plus margin still escapes. */
  function pursuitTarget() {
    var d = data();
    var limits = d.speedLimitsKmh || {};
    var over = d.pursuitOverLimitKmh;
    var margin = 0;
    if (typeof over === 'number') margin = over;
    else if (over && typeof over.length === 'number' && over.length) {
      var i = Math.max(0, Math.min(over.length - 1, state.wanted - 1));
      if (typeof over[i] === 'number') margin = over[i];
    }
    var cls = 'street';
    var pp = playerPos();
    if (pp && RC.world && typeof RC.world.nearestRoad === 'function') {
      var nr = RC.world.nearestRoad(pp);
      if (nr && nr['class'] && typeof limits[nr['class']] === 'number') {
        cls = nr['class'];
      }
    }
    var limit = typeof limits[cls] === 'number' ? limits[cls] : 50;
    return Math.max((limit + margin) / 3.6, CRUISE_MIN);
  }

  /* Nearest same-lane vehicle or wreck ahead of cruiser v within
     GAP_FULL, or null when the lane is clear (the player car is not in
     these lists — the traffic hard stop handles the player). */
  function gapAhead(v, list) {
    var best = null;
    for (var i = 0; i < list.length; i++) {
      var o = list[i];
      if (o === v || (o.dead && !o.wreck)) continue;
      var ox = o.x - v.x, oz = o.z - v.z;
      var od = Math.sqrt(ox * ox + oz * oz);
      if (od > GAP_FULL || od < 0.01) continue;
      var ahead = ox * v.fx + oz * v.fz;
      var lateral = Math.abs(ox * -v.fz + oz * v.fx);
      if (ahead > 0 && lateral < laneRoom(v, o) && (best === null || od < best)) best = od;
    }
    return best;
  }

  /* Proportionate pursuit speed. The traffic module integrates every
     vehicle at its road class speed and brakes higher speeds back toward
     it each frame, so writing v.speed here loses; instead the pursuit
     excess over what traffic integrated this frame is added to v.progress
     directly. Hard stops (v.speed 0: red lights, the player directly
     ahead) are left alone, and the excess is tapered off near same-lane
     traffic or wrecks ahead so cruisers never drive through them. At high
     stars a cruiser ahead of the player within block range slows to
     BLOCK_SLOW of the player speed — a rolling roadblock. */
  function matchSpeeds(dt, pp, target) {
    var graphCruiser = false;
    for (var g = 0; g < cruisers.length; g++) {
      if (!cruisers[g].dead && !cruisers[g].directPursuit) { graphCruiser = true; break; }
    }
    if (!graphCruiser) return;
    var list = ((RC.traffic && RC.traffic.vehicles) || []).concat(
      (RC.traffic && RC.traffic.wrecks) || [], roadblocks);
    var pf = playerForward();
    var fi = Math.max(0, Math.min(FOLLOW_GAP.length - 1, state.wanted - 1));
    var follow = FOLLOW_GAP[fi];
    /* a slow player is being arrested: close in regardless of the gap */
    var slowPlayer = catchable();
    for (var i = 0; i < cruisers.length; i++) {
      var v = cruisers[i];
      if (v.dead || v.directPursuit || v.skid || v.pass || v.standDown) { v.pursuitReal = v.speed; continue; }
      /* no pursuit excess while the player is an active threat */
      if (time < threatUntil) { v.pursuitReal = v.speed; continue; }
      var t = target;
      var rx = v.x - pp.x, rz = v.z - pp.z;
      if (state.wanted >= BLOCK_STARS) {
        var ahead = rx * pf.x + rz * pf.z;
        var lateral = Math.abs(rx * -pf.z + rz * pf.x);
        if (ahead > 2 && ahead < BLOCK_RANGE && lateral < 6 &&
            v.fx * pf.x + v.fz * pf.z > 0.3) {
          t = Math.min(t, playerSpeed() * BLOCK_SLOW);
        }
      }
      if (v.sirenStopSpeed != null) t = Math.min(t, v.sirenStopSpeed);
      /* Traffic already brakes for a blocked lane. Do not cancel the
         metres it still has to roll, or erase them from its momentum. */
      if (v.passCap != null) {
        var rolling = Math.max(v.speed, (v.pursuitReal || 0) - PASS_BRAKE * dt);
        t = Math.max(rolling, Math.min(t, v.passCap));
      }
      if (!(v.speed > 0)) { v.pursuitReal = 0; continue; }
      // Lane driving has already paid the drag and reduced acceleration.
      // The pursuit boost must never add that lost speed back.
      if (RC.models.wheelDamage.effects(v.mesh) || RC.aiVehicleDamage.power(v.mesh) < 1 ||
          !RC.aiVehicleDamage.mobile(v.mesh)) { v.pursuitReal = v.speed; continue; }
      var excess = t - v.speed;
      if (excess === 0) { v.pursuitReal = v.speed; continue; }
      var adv = excess * dt;
      if (adv > 0) {
        var gap = gapAhead(v, list);
        if (gap !== null) {
          if (gap <= GAP_MIN) { v.pursuitReal = v.speed; continue; }
          if (gap < GAP_FULL) adv *= (gap - GAP_MIN) / (GAP_FULL - GAP_MIN);
        }
        /* hold the star-level following distance behind a moving player */
        if (!slowPlayer) {
          var behind = -(rx * pf.x + rz * pf.z);
          var pgap = Math.sqrt(rx * rx + rz * rz);
          if (behind > 0 && pgap <= follow) { v.pursuitReal = v.speed; continue; }
          if (behind > 0 && pgap < follow + FOLLOW_TAPER) {
            adv *= (pgap - follow) / FOLLOW_TAPER;
          }
        }
        /* growth limit: the real speed may grow by at most REAL_GROWTH
           m/s per second against the remembered real speed of the last
           frame, so a car leaving a standstill cannot leap to full
           pursuit speed in one frame */
        var prevReal = (typeof v.pursuitReal === 'number') ? v.pursuitReal : v.speed;
        var room = prevReal + REAL_GROWTH * dt - v.speed;
        if (adv > room * dt) adv = (room > 0 ? room : 0) * dt;
      }
      var len = Math.max(edgeLen(v.edge), v.progress);
      v.progress = Math.max(0, Math.min(len, v.progress + adv));
      v.pursuitReal = v.speed + adv / dt;
    }
  }

  function ensurePoliceGlow(mesh) {
    if (mesh.userData.policeGlow) return mesh.userData.policeGlow;
    var redAsset = RC.policeGlowRed, blueAsset = RC.policeGlowBlue;
    if (!redAsset || !blueAsset || typeof redAsset.texture !== 'function' ||
        typeof blueAsset.texture !== 'function') return null;
    var glow = {};
    mesh.updateWorldMatrix(true, true);
    ['red', 'blue'].forEach(function (color) {
      var lamp = mesh.getObjectByName('lightbar-' + color);
      if (!lamp) return;
      var base = lamp.getWorldPosition(new THREE.Vector3());
      mesh.worldToLocal(base);
      var asset = color === 'red' ? redAsset : blueAsset;
      var material = new THREE.MeshBasicMaterial({
        map: asset.texture(), transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false,
        fog: false, toneMapped: false
      });
      var plane = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.3), material);
      plane.name = 'police-glow-' + color;
      plane.userData.lodPersistent = true;
      plane.position.copy(base);
      plane.visible = false;
      plane.raycast = function () {};   /* visual only, never a hit target */
      mesh.add(plane);
      glow[color] = { mesh: plane, material: material, base: base };
    });
    mesh.userData.policeGlow = glow;
    return glow;
  }

  function updatePoliceGlow(mesh, redOn, active) {
    var glow = ensurePoliceGlow(mesh);
    if (!glow) return;
    var camera = RC.camera && RC.camera.camera;
    ['red', 'blue'].forEach(function (color) {
      var g = glow[color];
      if (!g) return;
      var on = active && (redOn ? color === 'red' : color === 'blue');
      g.mesh.visible = on;
      g.material.opacity = on ? 0.9 : 0;
      if (!on || !camera) return;
      g.mesh.position.copy(g.base);
      var world = g.mesh.getWorldPosition(new THREE.Vector3());
      var direction = camera.position.clone().sub(world).normalize();
      var far = camera.position.distanceTo(world);
      world.addScaledVector(direction, Math.min(1, far * 0.3));
      g.mesh.scale.setScalar(Math.max(1, Math.min(4.5, far / 14)));
      g.mesh.position.copy(mesh.worldToLocal(world));
      g.mesh.lookAt(camera.position);
    });
  }

  /* Keep the vehicle identity for the audio mixer, without putting the
     driver back into traffic. Parked cars may have no traffic record. */
  var taken = null;

  function drivenEmergency() {
    var ps = RC.player && RC.player.state;
    var mesh = ps && ps.mode === 'driving' && ps.car && ps.car.mesh;
    if (!mesh || !mesh.parent || !(mesh.userData.lightbar || mesh.userData.beacons) ||
        (RC.car.health && RC.car.health.state(mesh) !== 'ok')) return null;
    return mesh;
  }

  function playerSirenSource() {
    var mesh = drivenEmergency();
    if (!mesh || !mesh.userData.sirenActive) return null;
    return taken && taken.mesh === mesh ? taken : mesh;
  }

  function playerSiren() { return !!playerSirenSource(); }

  function signal(mesh, phase, active, clock) {
    var bar = mesh.userData.lightbar, pair = mesh.userData.beacons;
    if (!bar && !pair) return;
    var red = (((clock === undefined ? time : clock) * 3 + phase) % 1) < 0.5;
    (bar ? bar.red : pair[0]).emissiveIntensity = active && red ? 1.5 : 0.05;
    (bar ? bar.blue : pair[1]).emissiveIntensity = active && !red ? 1.5 : 0.05;
    if (mesh.name === 'police-cruiser') updatePoliceGlow(mesh, red, active);
  }

  function releaseSignal() {
    if (!taken) return;
    taken.mesh.userData.sirenActive = false;
    signal(taken.mesh, 0, false);
    taken = null;
  }

  function syncDriver() {
    var mesh = drivenEmergency();
    if (taken && taken.mesh !== mesh) releaseSignal();
    if (mesh && !taken) taken = { mesh: mesh, phase: 0 };
    return mesh;
  }

  function togglePlayerSiren() {
    var mesh = syncDriver();
    if (!mesh) return false;
    mesh.userData.sirenActive = !mesh.userData.sirenActive;
    signal(mesh, taken.phase, mesh.userData.sirenActive);
    return true;
  }

  function flashLights() {
    var driver = syncDriver();
    if (driver) signal(driver, taken.phase, driver.userData.sirenActive);
    for (var i = 0; i < cruisers.length; i++) {
      var v = cruisers[i];
      if (v.dead || !v.mesh || !v.mesh.userData) continue;
      signal(v.mesh, v.phase, !v.standDown);
    }
    for (var k = 0; k < roadblocks.length; k++) {
      var rb = roadblocks[k];
      if (!rb.mesh || !rb.mesh.userData) continue;
      rb.mesh.userData.sirenActive = state.wanted >= ROADBLOCK_STARS;
      signal(rb.mesh, rb.phase, rb.mesh.userData.sirenActive);
    }
  }

  function updateSiren(pp) {
    /* Stars up means the pursuit siren is on. The traffic module reads
       this same mesh flag for its right-of-way at red lights (yield only
       to an occupied junction), so the flag is set here even when
       audio is unavailable — the same feed the dispatch module uses for
       ambulances and fire engines. */
    for (var ci = 0; ci < cruisers.length; ci++) {
      var cv = cruisers[ci];
      if (cv.dead || !cv.mesh || !cv.mesh.userData) continue;
      cv.mesh.userData.sirenActive = state.wanted > 0 && responding(cv) && !cv.officerOut;
    }
    if (!RC.audio || typeof RC.audio.siren !== 'function') return;
    var near = false;
    for (var i = 0; i < cruisers.length; i++) {
      var v = cruisers[i];
      if (!responding(v) || v.officerOut) continue;
      var dx = v.x - pp.x, dz = v.z - pp.z;
      if (dx * dx + dz * dz < SIREN_RANGE * SIREN_RANGE) { near = true; break; }
    }
    for (var k = 0; k < roadblocks.length && !near && state.wanted >= ROADBLOCK_STARS; k++) {
      var rb = roadblocks[k];
      var rdx = rb.x - pp.x, rdz = rb.z - pp.z;
      if (rdx * rdx + rdz * rdz < SIREN_RANGE * SIREN_RANGE) near = true;
    }
    var want = playerSiren() || (near && state.wanted > 0);
    if (want) {
      sirenOn = true;
      try { RC.audio.siren('police'); } catch (e) {}
    } else {
      stopSiren();
    }
  }

  /* ---------------- escape, busted, respawn ---------------- */

  function updateEscape(dt, pp) {
    if (state.wanted <= 0) { escapeTimer = 0; state.escapeSeenNear = false; escapeWait = 0; return; }
    var d = data();
    var far = typeof d.escapeDistance === 'number' ? d.escapeDistance : 150;
    var need = d.response.escapeSeconds[state.wanted - 1] || d.escapeTime || 15;
    var allFar = true, alive = false;
    for (var i = 0; i < cruisers.length; i++) {
      var v = cruisers[i];
      if (!responding(v)) continue;
      alive = true;
      var dx = v.x - pp.x, dz = v.z - pp.z;
      if (Math.hypot(v.x - lastSight.x, v.z - lastSight.z) <= far) state.escapeSeenNear = true;
      if (dx * dx + dz * dz <= far * far) {
        allFar = false;
      }
    }
    if (footOfficers.some(function (f) { return !f.officerDown && !f.leaving && footGap(f, pp) < FOOT_NEAR; })) allFar = false;
    /* Distance alone is not an escape: a cruiser must first have come
       within range, otherwise a distant spawn clears the star untouched.
       With no cruiser left, or none arriving in time, the star still
       clears: nothing else would ever end it. */
    /* gone from the scene before anybody got there is gone, too */
    if (!state.escapeSeenNear && (alive || RC.policeDispatch.pending()) &&
        Math.hypot(pp.x - lastSight.x, pp.z - lastSight.z) <= far) {
      escapeWait += dt;
      if (escapeWait < ESCAPE_ARRIVAL) { escapeTimer = 0; return; }
    }
    if (!searching) { escapeTimer = 0; return; }
    escapeTimer += dt;
    if (escapeTimer >= need) {
      escapeTimer = 0;
      setWanted(state.wanted - 1);
    }
  }

  /* Risk analysis read-out: true while the player counts as an active
     threat. No arrest attempt may start while this holds. */
  function threatActive() { return time < threatUntil; }
  /* a gun seen pointed at them is remembered like a shot */
  function threaten() {
    threatUntil = time + THREAT_SECONDS;
    wary = true;
    quiet = 0;
  }

  /* They are still holding off: a friend has his own rules. */
  function holding() {
    return wary && state.wanted > 0 && !friend() && !RC.player.handsUp && !(RC.arrest && RC.arrest.active);
  }

  /* What he holds that they can see. Fists and a dropped pistol are not it. */
  function armed() {
    var w = RC.weapons && RC.weapons.state, c = RC.combatInput;
    return !!c && !!c.heavy || !!w && w.equipped && !w.dropped && !(c && c.unarmed);
  }

  function officerSees(pp) {
    return !searching && footOfficers.concat(cruisers, roadblocks).some(function (v) {
      return !v.dead && !v.officerDown && Math.hypot(v.x - pp.x, v.z - pp.z) < YIELD_SEEN &&
        RC.policeSight.detected(v);
    });
  }

  /* Standing still, not aiming, striking or holding anything heavy, with an
     officer to see it: the pistol goes down and the hands go up. */
  function yielding(dt, pp) {
    var ps = RC.player.state, w = RC.weapons, c = RC.combatInput;
    var still = wary && state.wanted > 0 && !friend() && !threatActive() && ps.mode === 'foot' &&
      !RC.player.down && Math.abs(ps.speed) < 0.45 && !w.state.aiming && !c.heavy && c.attackAge >= 1000 &&
      !w.ammoState().reloading && !(RC.vehicleEntry && RC.vehicleEntry.active) && document.hasFocus();
    quiet = still && (quiet > 0 || officerSees(pp)) ? quiet + dt : 0;
    if (!holding() || quiet >= YIELD_WAIT || time < orderAt || !officerSees(pp)) return;
    orderAt = time + 6;
    RC.hud.flash(ps.mode !== 'foot' ? 'Police: get out with your hands up!' :
      c.heavy ? 'Police: put that weapon away! Stand still' : 'Police: drop your weapon! Stand still');
  }

  function releaseStop(officerPos, officerYaw) {
    arrestHoldUntil = time + ARREST_HOLD;
    for (var i = 0; i < footOfficers.length; i++) {
      var f = footOfficers[i];
      if (!f.arresting) continue;
      if (f.officerDown) {
        if (f.car) { delete f.car.officerOut; f.car.officerDown = true; }
        leftWreck(f);
        /* The visible arrest rig is already falling. Discard only its
           hidden pursuit stand-in, not a second body at the same spot. */
        disposeOfficer(f.root);
        footOfficers.splice(i, 1);
        break;
      }
      /* the chase goes on from where the arrest left him */
      f.arresting = false;
      f.x = officerPos.x;
      f.z = officerPos.z;
      f.root.rotation.y = officerYaw;
      f.root.visible = true;
      placeFoot(f, 0);
    }
    if (RC.app.getState() === 'busted') stopSiren();
  }

  /* A friend has no arrest scene here: held at a standstill beside an
     officer for a moment, he is taken on his own screen. */
  function checkFriendBusted(dt, pp) {
    var held = state.wanted && playerSpeed() < 0.45 && cruisers.concat(footOfficers).some(function (v) {
      return !v.dead && !v.officerDown && Math.hypot(v.x - pp.x, v.z - pp.z) <= CATCH_RADIUS;
    });
    caught = held ? caught + dt : 0;
    if (caught < 2) return;
    RC.lanPopulation.busted(suspect);
    setWanted(0);
  }

  function checkBusted(pp) {
    if (!state.wanted || playerSpeed() > 0.45 || RC.player.down ||
        RC.arrest.active || threatActive() || time < arrestHoldUntil) return;
    if (!friend() && RC.player.state.mode === 'tank') return;   /* nobody drags him out of it */
    if (!onFoot() && containing && !contained(pp)) return;
    if (holding()) {
      cruisers.forEach(function (v) {
        if (!v.dead && !v.officerDown && Math.abs(v.speed) <= 0.6 && RC.policeSight.detected(v) &&
            Math.hypot(v.x - pp.x, v.z - pp.z) <= CATCH_RADIUS) stepOutToCover(v, pp);
      });
      return;
    }
    for (var j = 0; j < footOfficers.length; j++) {
      var f = footOfficers[j];
      if (!RC.policeSight.detected(f) || f.officerDown || (f.balance && f.balance.owns) || footGap(f, pp) > CATCH_RADIUS) continue;
      leaveCover(f);
      if (RC.arrest.start(f.root, f, releaseStop)) {
        RC.pedestrians.balance.stop(f);
        f.arresting = true;
        f.root.visible = false;   /* the arrest scene shows him */
        return;
      }
      blocked();               /* another officer may have a way */
    }
    for (var i = 0; i < cruisers.length; i++) {
      var v = cruisers[i];
      if (!RC.policeSight.detected(v) || v.dead || v.officerDown || v.officerOut || Math.abs(v.speed) > 0.6) continue;
      var dx = v.x - pp.x, dz = v.z - pp.z;
      /* a car in the rolling roadblock settles further off than that */
      var reach = v.role ? BOXED : CATCH_RADIUS;
      if (dx * dx + dz * dz <= reach * reach) {
        if (RC.arrest.start(v.mesh, v, releaseStop)) return;
        blocked();
        stepOutToCover(v, pp);
      }
    }
    /* a player slow at a roadblock car is caught there too */
    for (var k = 0; k < roadblocks.length && state.wanted >= ROADBLOCK_STARS; k++) {
      var rb = roadblocks[k];
      if (!RC.policeSight.detected(rb) || rb.officerDown) continue;
      var rdx = rb.x - pp.x, rdz = rb.z - pp.z;
      if (rdx * rdx + rdz * rdz <= CATCH_RADIUS * CATCH_RADIUS) {
        if (RC.arrest.start(rb.mesh, rb, releaseStop)) return;
        blocked();
      }
    }
  }

  /* Somebody cannot get at him: hold the others back a second, then try
     again. Until then officers on foot keep their guns on the car. */
  function blocked() {
    arrestHoldUntil = time + 1;
    if (!onFoot()) blockedUntil = time + 2;
  }

  /* An officer who cannot walk up from his seat gets out and comes round on
     foot. The arrest is tried again from wherever he gets to. */
  function stepOutToCover(v, pp) {
    if (!onFoot()) getOut(v, pp);
  }

  function getOut(v, pp) {
    if (v.officerOut || (fireCruiser === v && fireOfficer.visible)) return;
    var h = v.mesh.rotation.y;
    var side = (v.x - pp.x) * Math.cos(h) - (v.z - pp.z) * Math.sin(h) > 0 ? 1 : -1;
    for (var i = 0; i < 2; i++, side = -side) {
      var at = { x: v.x + side * Math.cos(h) * 1.65, z: v.z - side * Math.sin(h) * 1.65 };
      if (footBlocked(at.x, at.z)) continue;
      var f = addFootOfficer(at, h);
      if (f) {
        f.car = v;
        v.officerOut = f;
      }
      return;
    }
  }

  /* A police officer: the packed officer with a drawn pistol, tagged so the
     player's bullets hit him. */
  function makeOfficer(name, onShot) {
    if (!scene) return null;
    var chars = RC.models && RC.models.characters;
    if (!chars || typeof chars.pedestrian !== 'function' ||
        !RC.pedestrians || typeof RC.pedestrians.rigWalker !== 'function' ||
        typeof RC.models.pistol !== 'function') return null;
    var root = null, rig = null;
    try {
      root = chars.officer() || chars.pedestrian(0);
      rig = RC.pedestrians.rigWalker(root);
    } catch (e) { root = null; rig = null; }
    if (!root) return null;
    root.name = name;
    var pistol = RC.models.pistol(null, true);
    pistol.rotation.x = -Math.PI / 2;
    if (rig) {
      pistol.position.copy(rig.palmR).sub(rig.elbowR.position).add(new THREE.Vector3(0, 0.015, -0.075));
      rig.elbowR.add(pistol);
    } else {
      pistol.position.set(0.3, 1.15, -0.25);
      root.add(pistol);
    }
    /* the flash card is light, not body */
    pistol.userData.flash.userData.weaponEffect = true;
    pistol.userData.flash.visible = false;
    root.userData.weaponTarget = 'person';
    root.userData.victimType = 'officer';
    root.userData.onShot = onShot;
    root.visible = false;
    return { root: root, rig: rig, pistol: pistol };
  }

  function buildFireOfficer() {
    if (fireOfficer) return;
    var o = makeOfficer('return-fire-officer', dropFireOfficer);
    if (!o) return;
    fireOfficer = o.root;
    fireRig = o.rig;
    fireGait = RC.gait.make(fireRig, fireOfficer);
    firePistol = o.pistol;
  }

  function hideFireOfficer() {
    fireCruiser = null;
    if (!fireOfficer) return;
    fireOfficer.visible = false;
    if (fireOfficer.parent) fireOfficer.parent.remove(fireOfficer);
    if (RC.npcWounds) RC.npcWounds.heal(fireOfficer);
  }

  /* Hit by the player: his fire ends at once. The weapons module tips the
     body; the limbs ease into the resting pose the walkers use. */
  function dropFireOfficer(info) {
    if (!fireOfficer) return;
    if (fireCruiser) fireCruiser.officerDown = true;
    layDown(fireOfficer, fireRig, firePistol, info);
    fireOfficer = fireRig = fireGait = firePistol = fireCruiser = null;
    returnFireAt = time + RETURN_FIRE_EVERY;
  }

  function layDown(root, rig, pistol, info) {
    pistol.userData.flash.visible = false;
    root.name = 'fallen-officer';
    var ahead = info.x * -Math.sin(root.rotation.y) +
      info.z * -Math.cos(root.rotation.y);
    var poses = RC.pedestrians.restPoses && RC.pedestrians.restPoses['pedestrian-officer'];
    var pose = (poses && poses[ahead >= 0 ? 1 : -1]) ||
      { spine: 0, legs: 0, arms: 0, lift: 0.22 };
    var limbs = [], gait = null;
    if (rig) {
      gait = RC.gait.make(rig, root);
      [['spine', pose.spine], ['legL', pose.legs], ['legR', pose.legs],
        ['armL', pose.arms], ['armR', pose.arms]].forEach(function (l) {
        var rot = rig[l[0]].rotation;
        limbs.push({ rot: rot, x: rot.x, z: rot.z, to: l[1] });
      });
    }
    var scale = 1 / (Math.hypot(info.x, info.z) || 1);
    fallenOfficers.push({ dx: info.x * scale, dz: info.z * scale, root: root, limbs: limbs, gait: gait, lift: pose.lift,
      y: root.position.y, at: time });
  }

  function removeFallen(i) {
    var f = fallenOfficers[i];
    if (f.body) f.body.remove();
    disposeOfficer(f.root);
    fallenOfficers.splice(i, 1);
  }

  function disposeOfficer(root) {
    if (root.parent) root.parent.remove(root);
    root.traverse(function (o) {
      if (!o.isMesh) return;
      o.geometry.dispose();
      o.material.dispose();
      if (o.isSkinnedMesh) o.skeleton.dispose();
    });
  }

  function clearFallen() {
    while (fallenOfficers.length) removeFallen(0);
  }

  function updateFallen(pp) {
    for (var i = fallenOfficers.length - 1; i >= 0; i--) {
      var f = fallenOfficers[i];
      var dx = f.root.position.x - pp.x, dz = f.root.position.z - pp.z;
      if (dx * dx + dz * dz > FALLEN_KEEP * FALLEN_KEEP) { removeFallen(i); continue; }
      var k = Math.min(1, (time - f.at) / FALLEN_SECONDS);
      if (f.tip) {
        f.root.quaternion.setFromAxisAngle(f.tip.axis, k * Math.PI / 2).multiply(f.tip.from);
        f.root.position.x = f.tip.x + f.dx * f.tip.slide * k * (2 - k);
        f.root.position.z = f.tip.z + f.dz * f.tip.slide * k * (2 - k);
        if (k === 1) f.tip = null;
      }
      if (k === 1 && !f.body && RC.pedestrians.registerBody) {
        f.body = RC.pedestrians.registerBody(f.root, f.y, f.dx, f.dz);
      }
      if (f.body) f.y = f.body.groundY;
      f.root.position.y = f.y + Math.sin(k * Math.PI / 2) * f.lift;
      if (f.gait) f.gait.fade(1 - k * k);
      for (var j = 0; j < f.limbs.length; j++) {
        var l = f.limbs[j];
        l.rot.x = l.x + (l.to - l.x) * k;
        l.rot.z = l.z * (1 - k);
      }
    }
  }

  /* Where he takes cover, in the car's own space (front is -Z): across
     the bonnet or the boot when the player is off to one side, and at the
     far corner when the player is straight ahead or behind. The car hides
     his legs, and the cabin never stands in the line between the two: who
     can shoot can be shot. The spot is a distance along the outline he
     walks round the car, from its front left corner. */
  function coverSpot(v, pp, out) {
    var h = v.mesh.rotation.y;
    var dx = pp.x - v.x, dz = pp.z - v.z;
    var d = Math.sqrt(dx * dx + dz * dz) || 1;
    var ux = (dx * Math.cos(h) - dz * Math.sin(h)) / d;
    var uz = (dx * Math.sin(h) + dz * Math.cos(h)) / d;
    var end = uz > 0 ? 1 : -1;
    if (Math.abs(ux) > 0.2) {
      var z = end * (out.z - 1.2);
      return ux < 0 ? 2 * out.x + z + out.z : 4 * out.x + 3 * out.z - z;
    }
    /* the player's own side of the corner, else the gun hand's side */
    var x = (Math.abs(ux) > 0.04 ? (ux > 0 ? 1 : -1) : -end) * (out.x - 0.52);
    return end > 0 ? x + out.x : 3 * out.x + 2 * out.z - x;
  }

  function outlinePoint(at, out) {
    if (at < 2 * out.x) return { x: at - out.x, z: -out.z };
    at -= 2 * out.x;
    if (at < 2 * out.z) return { x: out.x, z: at - out.z };
    at -= 2 * out.z;
    if (at < 2 * out.x) return { x: out.x - at, z: out.z };
    return { x: -out.x, z: out.z - (at - 2 * out.x) };
  }

  function outlineWorld(v, at, out) {
    var spot = outlinePoint(at, out), h = v.mesh.rotation.y;
    return { x: v.x + spot.x * Math.cos(h) + spot.z * Math.sin(h),
      z: v.z - spot.x * Math.sin(h) + spot.z * Math.cos(h) };
  }

  /* Is the outline free of walls all the way from one place to another? */
  function outlineFree(v, from, way, out, round) {
    for (var n = Math.ceil(Math.abs(way) / 0.3), i = 0; i <= n; i++) {
      var p = outlineWorld(v, (from + way * i / (n || 1) + 2 * round) % round, out);
      if (directBigHit(p.x, p.z, FIRE_WALL_GAP)) return false;
    }
    return true;
  }

  /* Stand the officer in cover behind the firing cruiser with the pistol
     up, facing the player. When the player moves he walks round the car to
     keep it between them, slowly enough to be flanked up close. */
  function updateFireOfficer(best, pp, active, dt) {
    if (!active || !best || !best.mesh) {
      hideFireOfficer();
      return;
    }
    buildFireOfficer();
    if (!fireOfficer) return;
    if (fireCruiser !== best) {
      fireCruiser = best;
      fireSpot = null;
    }
    var size = best.mesh.userData.size || { x: 2.1, z: 4.6 };
    var out = { x: size.x / 2 + 0.4, z: size.z / 2 + 0.4 };
    var round = 4 * (out.x + out.z);
    var want = coverSpot(best, pp, out);
    /* a wall beside the car: the nearest place along it that is free */
    buildDirectGrid();
    for (var off = 0; !outlineFree(best, want + off, 0, out, round);) {
      off = off > 0 ? -off : 0.3 - off;
      if (off > round / 2) { hideFireOfficer(); return; }   /* he cannot get out */
    }
    want = (want + off + round) % round;
    if (fireSpot === null) fireSpot = want;
    var way = want - fireSpot;
    way -= round * Math.round(way / round);   /* the short way round */
    if (!outlineFree(best, fireSpot, way, out, round)) {
      way -= round * (way > 0 ? 1 : -1);      /* walled off: the long way */
      if (!outlineFree(best, fireSpot, way, out, round)) way = 0;
    }
    var step = clampDirect(way, -COVER_WALK * dt, COVER_WALK * dt);
    fireSpot = (fireSpot + step + round) % round;
    var spot = outlineWorld(best, fireSpot, out);
    if (fireOfficer.parent !== scene) scene.add(fireOfficer);
    var wx = spot.x, wz = spot.z;
    fireOfficer.position.set(wx, RC.car && typeof RC.car.groundHeight === 'function' ?
      RC.car.groundHeight(wx, wz) : 0, wz);
    fireOfficer.rotation.y = Math.atan2(wx - pp.x, wz - pp.z);
    fireOfficer.visible = true;
    if (fireRig) {
      if (fireGait) fireGait.step(dt, wx, fireOfficer.position.y, wz, fireOfficer.rotation.y);
      /* arms out level over the car, both hands at the gun */
      fireRig.elbowL.rotation.x = fireRig.elbowR.rotation.x = 0;
      fireRig.spine.rotation.x = -0.11;
      fireRig.armL.rotation.x = 1.52;
      fireRig.armL.rotation.z = 0.48;
      fireRig.armR.rotation.x = 1.62;
      fireRig.armR.rotation.z = -0.21;
    }
  }

  // One search and one scheduled recheck per frame, shared by patrols.
  var searched, checked, lastMuzzle, hurtUntil = 0, peekAt = 0;

  function leaveCover(f) {
    /* a civilian's `defence` is his own (pedestrian-defence.js), not cover */
    if (!f.defence || !f.serviceWeapon) return;
    RC.policeCover.release(f.root);
    f.serviceWeapon.stop();
    f.serviceWeapon.restore();
    f.pose.stop();
    if (f.pistol) f.pistol.visible = !f.response;
    f.defence = null;
  }

  function defend(f, dt, pp) {
    if (!f.rig || !f.gait || friend() || !state.wanted || !(threatActive() || holding()) || RC.player.down ||
        footGap(f, pp) > RETURN_FIRE_RANGE || !lastMuzzle) {
      leaveCover(f);
      return false;
    }
    var root = f.root, search = RC.policeCover;
    if (!f.pose) f.pose = RC.models.officerCover(root, f.rig);
    if (!f.serviceWeapon) f.serviceWeapon = RC.models.crewWeapon(root, f.rig);
    var pose = f.pose, weapon = f.serviceWeapon;
    if (!pose || !weapon) return false;
    if (f.pistol) f.pistol.visible = false;
    if (!f.defence) f.defence = { next: 0, cursor: streetCursor };
    var d = f.defence;
    if (d.cursor < RC.crewThreats.latest) {
      if (RC.crewThreats.since(d.cursor).some(function (s) { return s.shooter === RC.player; }) &&
          RC.crewThreats.query(root, d.cursor).some(function (s) { return s.shooter === RC.player; })) {
        d.hold = time + 0.7;
        d.out = false;
      }
      d.cursor = RC.crewThreats.latest;
    }
    if (time < hurtUntil) d.out = false;
    function abandon() {
      search.release(root);
      d.spot = null;
      d.out = false;
      d.next = time + 0.15;
    }
    // Check the posed body before restoring its bones for this frame.
    if (d.spot && !checked && (time >= d.check || d.from.distanceTo(lastMuzzle) > 2)) {
      checked = true;
      d.check = time + 0.5;
      d.from = lastMuzzle;
      if (!search.valid(root, lastMuzzle, pose.sheltered && d.arrived ? pose : null)) abandon();
    }
    weapon.restore();
    pose.restore();
    if (!d.spot && !searched && time >= d.next) {
      searched = true;
      d.spot = search.choose(root, lastMuzzle);
      d.next = time + 1;
      d.from = lastMuzzle;
      d.check = time + 0.5;
      d.arrived = false;
    }
    // Try leaning first. Only leave the crouch if the muzzle is blocked.
    var r = d.spot, goal, lean = 0, aim = false;
    var face = Math.atan2(f.x - pp.x, f.z - pp.z);
    if (r) {
      if (r.path.length && footGap(f, r.path[0]) < 0.04) r.path.shift();
      if (!r.path.length && !d.out && footGap(f, r.cover) < 0.04) {
        if (!d.arrived) {
          d.arrived = true;
          // Give the nearest patrol the first opportunity to respond.
          d.hold = time + 0.75 + footGap(f, pp) * 0.018;
        }
        if (pose.sheltered && time >= Math.max(peekAt, d.hold, hurtUntil, returnFireAt - 0.25)) {
          peekAt = time + 0.65;
          d.out = true;
          d.end = time + 1.7;
          d.step = false;
        }
      }
      if (d.out && (time >= d.end || time < returnFireAt - 0.25)) d.out = false;
      if (d.out && !d.step) {
        lean = (r.peek.x - f.x) * Math.cos(face) - (r.peek.z - f.z) * Math.sin(face) > 0 ? 1 : -1;
      }
      goal = r.path[0] || (d.out && d.step ? r.peek : r.cover);
      if (footGap(f, goal) < 0.04) goal = null;
      aim = d.out && !goal;
    }
    var x = f.x, z = f.z;
    if (goal && !pose.active) {
      if (!search.reachable(root.position, goal)) abandon();
      else {
        var part = Math.min(1, FOOT_SPEED * stride(root) * dt / footGap(f, goal));
        f.x += (goal.x - f.x) * part;
        f.z += (goal.z - f.z) * part;
        face = Math.atan2(x - goal.x, z - goal.z);
        d.arrived = false;
      }
    }
    f.vx = (f.x - x) / dt;
    f.vz = (f.z - z) / dt;
    f.v = Math.hypot(f.vx, f.vz);
    root.rotation.y += clampDirect(angleDirect(face - root.rotation.y), -12 * dt, 12 * dt);
    f.groundY = RC.car.groundHeight(f.x, f.z);
    root.position.set(f.x, f.groundY, f.z);
    if (!pose.active) f.gait.step(dt, f.x, f.groundY, f.z, root.rotation.y, RC.car.groundHeight);
    pose.update(dt, !goal && (!aim || !!lean), lean);
    var target = new THREE.Vector3(pp.x, RC.car.groundHeight(pp.x, pp.z) + 1.05, pp.z);
    if (!friend() && onFoot() && RC.player.body) target.y = RC.player.body.rig.spine.getWorldPosition(new THREE.Vector3()).y + 0.24;
    weapon.update(dt, aim ? 'aim' : 'ready', aim ? target : null);
    if (threatActive() && RC.policeSight.visible && aim && pose.aimable && weapon.ready && time >= returnFireAt &&
        Math.abs(angleDirect(face - root.rotation.y)) < 0.15) {
      var origin = weapon.muzzle.getWorldPosition(new THREE.Vector3());
      var point = !friend() && onFoot() && RC.weapons.exposed(origin, root);
      var nearby = RC.weapons.coverCandidates(origin, target, 4 + target.distanceTo(lastMuzzle));
      if ((friend() || !onFoot() || point) && RC.crewCover.clear(origin, lastMuzzle, root, nearby) &&
          RC.crewCover.clear(origin, point || target, root, nearby)) {
        weapon.fire();
        returnFireAt = time + RETURN_FIRE_EVERY * reload(root);
        if (friend()) RC.lanCombat.officer(suspect, origin, target);
        else RC.weapons.policeShot(origin, target.clone().setY(target.y - 1.05), root, point);
        d.out = false;
        d.hold = returnFireAt + 0.25;
      } else if (lean) d.step = true;
      else d.out = false;
    }
    return true;
  }

  // Dispatch shares a last sighting. A shot still needs a clear line
  // from that particular officer's muzzle.
  var lastSight = new THREE.Vector3(), searching = false;

  /* a car that is called off has stopped looking */
  function looking(v) { return responding(v) && !v.standDown; }

  function pursuitPoint(pp) {
    var sight = RC.policeSight;
    if (sight.due(time)) {
      sight.update(time, footOfficers.concat(cruisers.filter(looking), roadblocks,
        RC.airPursuit.units()),
        fireCruiser, fireOfficer, fireRig, friend());
    }
    var away = !!friend();
    if (!state.wanted || !away && (RC.player.down || RC.arrest.active)) {
      searching = state.searching = false;
      /* whoever has him in hand knows his face and his car */
      if (state.wanted && RC.arrest.active) {
        RC.policeSearch.report(suspectCar());
        RC.policeSearch.report(null);
      }
      return lastSight.copy(pp);
    }
    searching = state.searching = !(sight.visible && RC.policeSearch.observe({
      /* a friend's car is not drawn here: seen is known */
      time: time, car: away ? null : suspectCar(), at: sight.lastSeen, obvious: away || threatActive(),
      faceSeen: playerSpeed() < 1 && sight.cones.some(function (c) {
        return c.visible && c.eye.distanceTo(c.lastSeen) < FACE_NEAR;
      })
    }));
    if (!searching) {
      lastSight.copy(sight.lastSeen);
      seenAt[suspect] = time;
    }
    return lastSight;
  }

  /* does any unit have this point in view? ignore: what stands there */
  function watches(point, ignore) {
    return footOfficers.concat(cruisers.filter(looking), roadblocks, RC.airPursuit.units())
      .some(function (u) {
        var root = u.onFoot ? u.root : u.mesh;
        return !u.dead && !u.officerDown && !u.officerOut && !u.arresting &&
          !(u.balance && u.balance.owns) && !!root && !!root.parent && root.visible &&
          RC.policeSight.witness(u, point, ignore, 150);
      });
  }

  /* The player here has shaken them off for good: his stars, the search for
     him and the calls still on their way. What others are wanted for stays. */
  function pardon(seat) {
    seat = seat || 1;
    RC.crimeReports.drop(seat);
    delete assaults[seat];
    if (suspect === seat) setWanted(0);
    else {
      delete record[seat];
      delete files[seat];
      delete seenAt[seat];
      RC.policeSearch.forget(seat);
    }
  }

  /* Those the force is not after just now: their stars go while no unit sees
     them, and one in view is taken up when the one chased is lost. */
  function watchOthers(dt) {
    othersIn += dt;
    if (othersIn < 0.2) return;
    var step = othersIn, inView = 0, units = null;
    othersIn = 0;
    Object.keys(record).forEach(function (key) {
      var seat = Number(key), stars = record[key];
      if (seat === suspect || !stars) return;
      var f = seat === 1 ? null : RC.lanPopulation && RC.lanPopulation.suspect(seat);
      if (seat !== 1 && !f) return;
      var ps = RC.player.state, foot = f ? f.foot : ps.mode === 'foot';
      var pos = f ? f.pos : ps.mode !== 'driving' ? ps.pos : RC.car.state.pos;
      var car = !f && !foot ? suspectCar() : null;
      var point = pos.clone();
      point.y += f && f.crouch ? 0.8 : foot ? 1.3 : 1;
      units = units || footOfficers.concat(cruisers.filter(responding), roadblocks,
        RC.airPursuit.units());
      var seen = units.some(function (u) {
        var root = u.onFoot ? u.root : u.mesh;
        return !u.dead && !u.officerDown && !u.officerOut && !u.arresting &&
          !(u.balance && u.balance.owns) && !!root && !!root.parent && root.visible &&
          RC.policeSight.witness(u, point, f ? null : car || RC.car.mesh, 150);
      });
      var file = files[seat] || (files[seat] = { at: pos.clone(), timer: 0, wait: 0, near: false });
      if (seen) {
        RC.policeSearch.seat(seat);
        seen = RC.policeSearch.observe({ time: time, car: car, at: pos, obvious: !!f, faceSeen: false });
        RC.policeSearch.seat(suspect);
      }
      if (seen) {
        seenAt[seat] = time;
        file.at.copy(pos);
        file.timer = 0;
        inView = seat;
        return;
      }
      file.timer += step;
      var d = data();
      if (file.timer < (d.response.escapeSeconds[stars - 1] || d.escapeTime || 15)) return;
      file.timer = 0;
      record[key] = stars - 1;
      if (!record[key]) {
        delete seenAt[seat];
        delete files[seat];
        RC.policeSearch.forget(seat);
      }
    });
    if (inView && searching && !RC.arrest.active &&
        time - Math.max(turnedAt, seenAt[suspect] || 0) > LOST_FOR) turnTo(inView);
  }

  function leaveDisabledCruisers() {
    cruisers.forEach(function (v) {
      if (v.dead || v.officerDown || v.officerOut || v.skid ||
          v.speed > 0.05 || RC.aiVehicleDamage.mobile(v.mesh)) return;
      var h = v.mesh.rotation.y, c = Math.cos(h), s = Math.sin(h);
      var size = v.mesh.userData.size;
      var door = (size ? size.x / 2 : 1.05) + FOOT_ROOM + 0.35;
      for (var side = -1; side <= 1; side += 2) {
        var at = { x: v.x + side * c * door - s * 0.45, z: v.z - side * s * door - c * 0.45 };
        if (footBlocked(at.x, at.z)) continue;
        var officer = addFootOfficer(at, h);
        if (officer) {
          v.driverOut = true;
          v.officerOut = officer;
          officer.wreck = v;      /* no getting back in: not his f.car */
          v.mesh.userData.sirenActive = false;
          if (state.wanted && !cruisers.some(responding)) callBackup();
          return;
        }
      }
    });
  }

  function updateReturnFire(dt, pp) {
    searched = checked = false;
    updateFallen(pp);
    var active = state.wanted && (threatActive() || holding());
    if (!active) lastMuzzle = null;
    else if (!threatActive() || !lastMuzzle) lastMuzzle = new THREE.Vector3(pp.x, RC.car.groundHeight(pp.x, pp.z) + 1.3, pp.z);
    var tactical = state.wanted >= data().response.tactical && !searching;
    var team = tactical ? footOfficers.filter(function (f) { return f.tactical && !f.officerDown; }).length : 0;
    if ((active && lastMuzzle || tactical) && !RC.player.down) {
      cruisers.forEach(function (v) {
        if (tactical && team >= 2) return;
        if (v.inbound || !responding(v) || v.officerOut || Math.abs(v.speed) > 0.5 ||
            footGap(v, pp) > RETURN_FIRE_RANGE) return;
        var h = v.mesh.rotation.y;
        var side = (v.x - pp.x) * Math.cos(h) - (v.z - pp.z) * Math.sin(h) > 0 ? 1 : -1;
        var at = { x: v.x + side * Math.cos(h) * 1.65, z: v.z - side * Math.sin(h) * 1.65 };
        if (footBlocked(at.x, at.z)) return;
        var f = addFootOfficer(at, h);
        if (f) {
          f.car = v;
          f.tactical = tactical;
          if (tactical) team++;
          v.officerOut = f;
        }
      });
    }
    if (state.wanted && onFoot() && !RC.player.down && !RC.arrest.active) {
      cruisers.forEach(function (v) {
        if (responding(v) && !(searching && cruisers.some(function (c) { return c.officerOut && !c.dead; })) &&
          RC.policeDispatch.dismount(v, pp, dt)) getOut(v, pp);
      });
    }
    var cover = active ? null : coverCruiser(pp);
    updateFireOfficer(cover, pp, !!cover, dt);
    updateFootOfficers(dt, pp);
  }

  /* ---------------- officers who lost their cruiser ---------------- */

  /* May he simply get in? Only with its officer down, or out and well away
     from both him and the car. */
  /* a friend's copy of the town's police car: the town answers for it */
  function theirs(v) {
    return !!(v.net && RC.lanPopulation && RC.lanPopulation.guest()) &&
      (v.type === 'cruiser' || roadblocks.indexOf(v) >= 0);
  }

  /* does its officer keep it from one standing at `by`, by default the
     player here */
  function guarded(v, by) {
    if (v.officerDown || theirs(v) ||
        cruisers.indexOf(v) < 0 && roadblocks.indexOf(v) < 0) return false;
    var at = RC.arrest ? RC.arrest.officerOf(v) : null;
    if (!at && v.officerOut && v.officerOut.onFoot) at = v.officerOut.root.position;
    if (!at && fireCruiser === v && fireOfficer.visible) at = fireOfficer.position;
    if (!at) return true;                       /* he is at the wheel */
    var pp = by || playerPos();
    return Math.hypot(at.x - pp.x, at.z - pp.z) < CONTEST_REACH ||
      Math.hypot(at.x - v.x, at.z - v.z) < CONTEST_REACH;
  }

  function free(v) {
    return (cruisers.indexOf(v) >= 0 || roadblocks.indexOf(v) >= 0) && !guarded(v);
  }

  /* What to tell him who was refused this police car. */
  function refusal(v) {
    return v.officerOut || (fireCruiser === v && fireOfficer.visible) ||
      (RC.arrest && RC.arrest.officerOf(v)) ?
      'The officer will not let you take this car' : 'There is an officer in the car';
  }

  /* He reaches for a police car. True when its officer will not have it: one
     still inside gets out to arrest him. */
  function contest(v) {
    if (!guarded(v)) return false;
    if (!v.officerOut && state.wanted && !RC.arrest.active && !RC.player.down && !threatActive() && !holding()) {
      RC.arrest.start(v.mesh, v, releaseStop);
    }
    return true;
  }

  /* While one makes an arrest, another who can see him gets out of his own
     car and covers: gun up, no shot. */
  function coverCruiser(pp) {
    var arresting = RC.arrest && RC.arrest.source, best = null, near = COVER_RANGE;
    if (!arresting) return null;
    buildDirectGrid();
    cruisers.forEach(function (v) {
      var gap = Math.hypot(v.x - pp.x, v.z - pp.z);
      if (v === arresting || v.dead || !v.mesh || v.officerDown || v.officerOut ||
          Math.abs(v.speed) > 0.5 || gap >= (v === fireCruiser ? COVER_RANGE : near) ||
          !RC.policeSight.detected(v)) return;
      best = v;
      near = v === fireCruiser ? 0 : gap;
    });
    return best;
  }

  /* The player takes this police car: from here on it is his alone. It
     leaves the police without being disposed, keeping its signal and phase,
     and its officer comes after him on foot, from where he stands if he was
     out already. True when the car was a police car. */
  function takeCruiser(v) {
    if (theirs(v)) {
      var copy = roadblocks.indexOf(v);
      if (copy >= 0) roadblocks.splice(copy, 1);
      return true;
    }
    if (cruisers.indexOf(v) < 0 && roadblocks.indexOf(v) < 0) return false;
    releaseSignal();
    detach(v);
    taken = v;
    return true;
  }

  /* a friend drives off in one: the force lets go of it, and a road block's
     car leaves the town's own picture */
  function driveOff(v) {
    var block = roadblocks.indexOf(v) >= 0;
    if (!block && cruisers.indexOf(v) < 0) return;
    detach(v);
    if (block) disposeCarMesh(v.mesh);
  }

  /* it is no longer a police unit; its officer stays behind on foot */
  function detach(v) {
    var i = cruisers.indexOf(v), k = roadblocks.indexOf(v);
    var out = RC.arrest ? RC.arrest.leave(v) : null;
    if (fireCruiser === v) {
      if (fireOfficer.visible) out = fireOfficer.position.clone();
      hideFireOfficer();
    }
    if (i >= 0) cruisers.splice(i, 1);
    else roadblocks.splice(k, 1);
    var ud = v.mesh.userData;
    delete ud.roadblock;
    if (v.officerOut && v.officerOut.onFoot) {
      v.officerOut.car = v.officerOut.wreck = null;
      delete v.officerOut;
    } else if (!v.officerDown) {
      var h = v.mesh.rotation.y;
      addFootOfficer(out || { x: v.x - Math.cos(h) * 1.48, z: v.z + Math.sin(h) * 1.48 }, h);
    }
    arrestHoldUntil = Math.max(arrestHoldUntil, time + ARREST_HOLD);
    if (i >= 0 && state.wanted > 0 && cruisers.filter(responding).length < state.wanted) {
      orderCruisers(state.wanted - cruisers.filter(responding).length);
    }
  }

  function addFootOfficer(at, yaw) {
    var f = { x: at.x, z: at.z, v: 0, side: 1, onFoot: true, officerDown: false };
    var o = makeOfficer('foot-officer', function (info) { dropFootOfficer(f, info); });
    if (!o) return;
    f.root = o.root;
    f.rig = o.rig;
    f.balance = RC.pedestrians.balance.create(f.root);
    f.gait = RC.gait.make(f.rig, f.root);
    f.pistol = o.pistol;
    f.blob = new THREE.Mesh(new THREE.CircleGeometry(0.37, 24),
      new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.31, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
    f.blob.rotation.x = -Math.PI / 2;
    f.blob.scale.y = 0.62;
    f.blob.raycast = function () {};
    f.root.add(f.blob);
    f.root.userData.onFoot = true;
    f.root.rotation.y = yaw;
    f.root.visible = true;
    scene.add(f.root);
    placeFoot(f, 0);
    footOfficers.push(f);
    return f;
  }

  /* Its officer is gone for good: the wreck's seat is empty. */
  function leftWreck(f) {
    if (!f.wreck) return;
    delete f.wreck.officerOut;
    f.wreck.officerDown = true;
  }

  function dropFootOfficer(f, info) {
    var i = footOfficers.indexOf(f);
    if (i < 0) return;
    footOfficers.splice(i, 1);
    RC.pedestrians.balance.stop(f);
    leaveCover(f);
    if (f.car) { delete f.car.officerOut; f.car.officerDown = true; }
    leftWreck(f);
    f.officerDown = true;
    if (f.serviceWeapon) f.serviceWeapon.stop();
    f.root.remove(f.blob);
    f.blob.geometry.dispose();
    f.blob.material.dispose();
    layDown(f.root, f.rig, f.pistol, info);
  }

  /* A fall that is not a direct shot at his own figure: the weapons module
     tips those, this one is tipped by updateFallen. */
  function tipFootOfficer(f, dx, dz, slide) {
    var d = Math.hypot(dx, dz) || 1;
    f.root.userData.shotDown = true;
    dropFootOfficer(f, { x: dx / d, z: dz / d });
    var fallen = fallenOfficers[fallenOfficers.length - 1];
    fallen.tip = { from: f.root.quaternion.clone(), x: f.x, z: f.z, slide: slide,
      axis: new THREE.Vector3(dz / d, 0, -dx / d) };
  }

  function clearFootOfficers() {
    while (footOfficers.length) disposeOfficer(footOfficers.pop().root);
  }

  /* where one stands to get back into the car, on the side he is on */
  function doorOf(f) {
    var v = f.car, h = v.mesh.rotation.y, size = v.mesh.userData.size;
    var out = (size ? size.x / 2 : LEFT_CAR_X) + 0.6;
    var side = (f.x - v.x) * Math.cos(h) - (f.z - v.z) * Math.sin(h) > 0 ? 1 : -1;
    return { x: v.x + side * Math.cos(h) * out, z: v.z - side * Math.sin(h) * out };
  }

  function footGap(f, pp) { return Math.hypot(f.x - pp.x, f.z - pp.z); }

  function placeFoot(f, dt) {
    var floor = RC.car && typeof RC.car.groundHeight === 'function' ? RC.car.groundHeight : null;
    var y = floor ? floor(f.x, f.z) : 0;
    f.root.position.set(f.x, y, f.z);
    f.blob.position.y = 0.025;
    if (f.gait) f.gait.step(dt, f.x, y, f.z, f.root.rotation.y, floor);
  }

  /* Is this place inside a car, given the car's middle and heading? */
  function inCar(x, z, cx, cz, yaw, size, room) {
    var dx = x - cx, dz = z - cz, c = Math.cos(yaw), s = Math.sin(yaw);
    return Math.abs(dx * c - dz * s) < (size ? size.x / 2 : LEFT_CAR_X) + room &&
      Math.abs(dx * s + dz * c) < (size ? size.z / 2 : LEFT_CAR_Z) + room;
  }

  function inPlayerCar(x, z, room) {
    var car = RC.player && RC.player.state && RC.player.state.car;
    var st = RC.car && RC.car.state;
    return !onFoot() && !!st && !!st.pos && inCar(x, z, st.pos.x, st.pos.z, st.heading,
      car && car.mesh && car.mesh.userData.size, room);
  }

  function footBlocked(x, z) {
    if (directBigHit(x, z, FOOT_ROOM) || inPlayerCar(x, z, FOOT_ROOM)) return true;
    var list = ((RC.traffic && RC.traffic.vehicles) || []).concat(roadblocks);
    for (var i = 0; i < list.length; i++) {
      var o = list[i];
      if (!o.mesh || Math.abs(o.x - x) > 7 || Math.abs(o.z - z) > 7) continue;
      if (inCar(x, z, o.x, o.z, o.mesh.rotation.y, o.mesh.userData.size, FOOT_ROOM)) return true;
    }
    return false;
  }

  /* The way he runs: straight at the player, or the nearest free way to one
     side of that. He keeps to the side he chose, so he gets round things. */
  function footWay(f, pp) {
    var want = Math.atan2(f.x - pp.x, f.z - pp.z);
    if (footBlocked(f.x, f.z)) return want;     /* squeezed in: out of it first */
    for (var turn = 0; turn <= 2.7; turn += 0.3) {
      for (var s = 0; s < (turn ? 2 : 1); s++) {
        var side = s ? -f.side : f.side, yaw = want + turn * side;
        var free = true;
        for (var d = 0.3; free && d <= 1.2; d += 0.3) {
          free = !footBlocked(f.x - Math.sin(yaw) * d, f.z - Math.cos(yaw) * d);
        }
        if (!free) continue;
        if (turn > 0.7) f.side = side;
        return yaw;
      }
    }
    return null;
  }

  // A crew shot is a threat to nearby patrols, never a player crime.
  // Only the person who actually fired is eligible, even in a crowd.
  var streetShots = new Map(), streetCursor = 0;

  function clearStreetShots() {
    streetShots.clear();
    RC.policeCover.reset();
    lastMuzzle = null;
    hurtUntil = peekAt = 0;
    streetCursor = RC.crewThreats.latest;
  }

  function watchStreetShots() {
    var records = RC.crewThreats;
    if (streetCursor !== records.latest) {
      records.since(streetCursor).forEach(function (shot) {
        var root = shot.shooter;
        if (root === RC.player) {
          lastMuzzle = shot.from;
          if (shot.victim && shot.victim.userData && shot.victim.userData.victimType === 'officer') hurtUntil = time + 1;
        }
        if (root && root.userData && root.userData.crewId) {
          streetShots.set(root, { at: shot.from, until: time + 6 });
        }
      });
      streetCursor = records.latest;
    }
    streetShots.forEach(function (shot, root) {
      if (time >= shot.until || !root.parent || !root.visible || root.userData.shotDown) {
        streetShots.delete(root);
      }
    });
  }

  function respondToCrew(f, dt) {
    if ((f.defence || threatActive() || holding()) && defend(f, dt, searching ? lastSight : playerPos())) return true;
    if (!f.rig || !f.gait || (!streetShots.size && !f.response)) return false;
    var target = null, range = RETURN_FIRE_RANGE;
    // An officer already pursuing the player stays on that assignment.
    if (!(f.onFoot && state.wanted)) {
      streetShots.forEach(function (shot, root) {
        var d = footGap(f, shot.at);
        if (d < range && !root.userData.shotDown && root.visible && root.parent) {
          target = root;
          range = d;
        }
      });
    }
    if (!target && !f.response) return false;
    if (!f.serviceWeapon) f.serviceWeapon = RC.models.crewWeapon(f.root, f.rig);
    var weapon = f.serviceWeapon;
    if (!weapon) return false;
    weapon.restore();
    if (!f.response) {
      f.response = { trail: [{ x: f.x, z: f.z }], check: 0 };
      f.side = 1;
      if (f.pistol) f.pistol.visible = false;
    }
    var r = f.response;
    var aim = target && target.getWorldPosition(new THREE.Vector3());
    if (aim) aim.y += 1.15;
    if (target && (r.target !== target || time >= r.check)) {
      var eye = f.root.position.clone();
      eye.y += 1.5;
      r.visible = RC.crewCover.clear(eye, aim, f.root);
      r.check = time + 0.3;
    }
    r.target = target;
    // Approach the last audible shot until the actual shooter is visible.
    // Retrace the approach around corners to resume the paused patrol route.
    var last = r.trail[r.trail.length - 1];
    if (target && footGap(f, last) > 1) r.trail.push({ x: f.x, z: f.z });
    if (!target && r.trail.length > 1 && footGap(f, last) < 0.2) {
      r.trail.pop();
      last = r.trail[r.trail.length - 1];
    }
    var goal = !target ? last : r.visible ? aim : streetShots.get(target).at;
    var gap = footGap(f, goal);
    if (!target && (f.onFoot || gap < 0.12)) {
      RC.crewFire.update(dt, f.root, weapon, null, null);
      weapon.stop();
      if (f.pistol) f.pistol.visible = true;
      f.response = null;
      return false;
    }
    var hold = target && r.visible && gap <= FIRE_STANDOFF;
    var face = Math.atan2(f.x - goal.x, f.z - goal.z);
    var previousX = f.x, previousZ = f.z;
    if (!hold) {
      var yaw = footWay(f, goal);
      if (yaw !== null) {
        face = yaw;
        var step = Math.min(gap, dt * (target ? FOOT_SPEED : 1.6) * stride(f.root));
        f.x -= Math.sin(face) * step;
        f.z -= Math.cos(face) * step;
      }
    }
    f.vx = (f.x - previousX) / dt;
    f.vz = (f.z - previousZ) / dt;
    f.root.rotation.y += clampDirect(angleDirect(face - f.root.rotation.y), -8 * dt, 8 * dt);
    f.groundY = RC.car.groundHeight(f.x, f.z);
    f.root.position.set(f.x, f.groundY, f.z);
    f.gait.step(dt, f.x, f.groundY, f.z, f.root.rotation.y, RC.car.groundHeight);
    var ready = hold && Math.abs(angleDirect(face - f.root.rotation.y)) < 0.2;
    weapon.update(dt, ready ? 'aim' : target ? 'ready' : 'holster', ready ? aim : null);
    RC.crewFire.update(dt, f.root, weapon, ready ? target : null, aim);
    return true;
  }

  function updateFootOfficers(dt, pp) {
    var st = RC.car && RC.car.state;
    for (var i = footOfficers.length - 1; i >= 0; i--) {
      var f = footOfficers[i], gap = footGap(f, pp);
      if (f.arresting) {
        if (RC.arrest.active) continue;
        f.arresting = false;
        f.root.visible = true;
      }
      var lost = gap > FOOT_KEEP || (!state.wanted && gap > FOOT_NEAR);
      /* done here: he walks back to his car. Turned, he is not turned again
         by a suspect who hovers at the edge. */
      f.leaving = !!f.car && !threatActive() && (!state.wanted || gap > (f.leaving ? 30 : 35));
      /* not into a car a friend is getting into */
      var door = f.leaving && responding(f.car) && !f.car.pulled ? doorOf(f) : null;
      /* nobody vanishes while being watched: only at the car door, or unseen */
      if ((lost || f.leaving) && (!inView(f.x, f.z) || (door && footGap(f, door) < 0.4))) {
        leaveCover(f);
        if (f.car) delete f.car.officerOut;
        leftWreck(f);
        disposeOfficer(f.root);
        footOfficers.splice(i, 1);
        continue;
      }
      if (st && Math.abs(st.speed) > FOOT_HIT_SPEED && inPlayerCar(f.x, f.z, 0.2)) {
        var way = st.speed < 0 ? 1 : -1;
        tipFootOfficer(f, way * Math.sin(st.heading), way * Math.cos(st.heading),
          Math.min(6, Math.abs(st.speed) * 0.5));
        if (typeof RC.car.personImpact === 'function') RC.car.personImpact();
        RC.police.report('personHarm', { victim: 'officer', x: f.x, z: f.z });
        continue;
      }
      if (f.melee) {
        leaveCover(f);             /* in a fight: melee.js moves him */
        f.melee(f, dt);
        f.pistol.userData.flash.visible = false;
        placeFoot(f, dt);
        continue;
      }
      var balance = RC.pedestrians.balance;
      if (st && Math.abs(st.speed) > 0.5 && inPlayerCar(f.x, f.z, 0.2)) {
        var sign = st.speed < 0 ? 1 : -1;
        balance.brush(f, sign * Math.sin(st.heading), sign * Math.cos(st.heading), Math.abs(st.speed));
      }
      if (balance.before(f, dt)) {
        leaveCover(f);
        f.v = f.vx = f.vz = 0;
        f.pistol.userData.flash.visible = false;
        continue;
      }
      if (respondToCrew(f, dt)) {
        balance.after(f, dt);
        continue;
      }
      var previousX = f.x, previousZ = f.z;
      if (st && inPlayerCar(f.x, f.z, FOOT_ROOM)) {
        var c = Math.cos(st.heading), s = Math.sin(st.heading);
        var aside = ((f.x - st.pos.x) * c - (f.z - st.pos.z) * s < 0 ? -1 : 1) * FOOT_SPEED * dt;
        f.x += c * aside;
        f.z -= s * aside;
      }
      var face = Math.atan2(f.x - pp.x, f.z - pp.z), pace = 0;
      /* under his fire they hold off instead of running up one by one */
      var room = gap - (searching ? 0.45 : threatActive() || holding() ? FIRE_STANDOFF : onFoot() ? 1.3 : 2.4);
      var covering = time < blockedUntil && !onFoot() && gap < COVER_STAND;
      if (covering) face = faceWreck(f);
      if (f.leaving) {
        var left = door ? footGap(f, door) : 0, way = left ? footWay(f, door) : null;
        if (way !== null) { face = way; pace = Math.min(state.wanted ? 3.5 : 1.6, left * 3); }
      } else if (state.wanted > 0 && room > 0 && !covering) {
        var yaw = footWay(f, pp);
        /* easing up near him, so running beside him stays smooth */
        if (yaw !== null) { face = yaw; pace = Math.min(FOOT_SPEED * stride(f.root), playerSpeed() + room * 3); }
      }
      /* as near the spot as he gets with nobody in sight: he looks all round */
      if (searching && !f.leaving && f.car && (room < 0.5 || !pace)) {
        pace = 0;
        face = f.car.mesh.rotation.y + Math.PI * Math.sin(time * 0.9);
      }
      f.v += clampDirect(pace - f.v, -12 * dt, 7 * dt);
      f.root.rotation.y += clampDirect(angleDirect(face - f.root.rotation.y), -9 * dt, 9 * dt);
      if (pace) {
        f.x -= Math.sin(face) * f.v * dt;
        f.z -= Math.cos(face) * f.v * dt;
      } else f.v = 0;
      if (f.balance) balance.clearStride(f, dt);
      f.vx = (f.x - previousX) / dt;
      f.vz = (f.z - previousZ) / dt;
      placeFoot(f, dt);
      if (covering) takeAim(f.rig);
      balance.after(f, dt);
    }
  }

  /* At the body of the car: one on its side or roof shows beside the place
     where it stands. */
  function faceWreck(f) {
    var car = RC.car.state, lie = RC.vehicleRoll.lie(RC.car.mesh), off = lie ? lie.off : 0;
    return Math.atan2(f.x - car.pos.x - Math.cos(car.heading) * off,
      f.z - car.pos.z + Math.sin(car.heading) * off);
  }

  /* arms out level, both hands at the gun */
  function takeAim(rig) {
    rig.elbowL.rotation.x = rig.elbowR.rotation.x = 0;
    rig.armL.rotation.x = 1.52;
    rig.armL.rotation.z = 0.48;
    rig.armR.rotation.x = 1.62;
    rig.armR.rotation.z = -0.21;
  }

  function nearestRespawn(pp) {
    var list = (RC.data && RC.data.pois && RC.data.pois.respawns) || [];
    var best = null, bestD = Infinity;
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      var dx = pp ? s.x - pp.x : 0, dz = pp ? s.z - pp.z : 0;
      var d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = s; }
    }
    return best || list[0] || null;
  }

  function respawnHeading(spot) {
    var f = playerForward();
    var h = Math.atan2(-f.x, -f.z);
    if (RC.world && typeof RC.world.nearestRoad === 'function') {
      var nr = RC.world.nearestRoad({ x: spot.x, y: 0, z: spot.z });
      if (nr && nr.tangent) {
        var t = nr.tangent;
        var th = Math.atan2(-t.x, -t.z);
        h = (t.x * f.x + t.z * f.z) >= 0 ? th : th + Math.PI;
      }
    }
    return h;
  }

  function respawn() {
    turnTo(1);                /* he who was caught; friends stay wanted */
    releaseSignal();
    var pp = RC.app.getState() === 'dead' ? RC.player.state.pos : playerPos();
    var spot = nearestRespawn(pp);
    var heading = spot ? respawnHeading(spot) : 0;
    clearCruisers();
    clearRoadblocks();
    hideFireOfficer();
    clearFallen();
    clearFootOfficers();
    clearStreetShots();
    RC.policeDispatch.reset();
    state.wanted = 0;
    delete record[1]; delete assaults[1]; delete files[1]; delete seenAt[1];
    state.escapeSeenNear = false; escapeWait = 0;
    escapeTimer = 0;
    speedTimer = 0;
    takedownTimer = 0;
    if (RC.pursuitPit) RC.pursuitPit.reset();
    RC.policeSearch.reset();
    state.searching = false;
    cooldowns = {};
    incidents = [];
    RC.crimeReports.clear();
    stopSiren();
    RC.airPursuit.reset();
    if (spot && RC.car && typeof RC.car.reset === 'function') {
      RC.car.reset({ x: spot.x, y: 0, z: spot.z }, heading);
      if (RC.lanStartAgain) RC.lanStartAgain.tell();
      if (RC.camera && typeof RC.camera.snap === 'function' && RC.car.state) {
        RC.camera.snap(RC.car.state);
      }
      /* the game moved the player: drop the walkers around the old
         spot so the streets around the new one fill at once */
      if (RC.pedestrians && typeof RC.pedestrians.reset === 'function') {
        RC.pedestrians.reset();
      }
    }
    if (RC.app && typeof RC.app.setState === 'function') {
      RC.app.setState('play');
    }
  }

  /* ---------------- module ---------------- */

  /* A guest's road blocks: the host's, where it has them now. */
  function mirrorRoadblocks(rows) {
    var have = {};
    roadblocks.forEach(function (rb) { if (rb.net) have[rb.net] = rb; });
    rows.forEach(function (r) {
      var rb = have[r.id];
      /* rows sent before the town heard that we drive it off */
      if (!rb && RC.lanTrafficEntry && RC.lanTrafficEntry.mine(r.id)) return;
      if (!rb) {
        var mesh = RC.models.vehicles.cruiser();
        if (scene) scene.add(mesh);
        rb = { net: r.id, mesh: mesh, born: time, phase: 0 };
        roadblocks.push(rb);
      }
      delete have[r.id];
      rb.x = r.x; rb.z = r.z; rb.fx = -Math.sin(r.h); rb.fz = -Math.cos(r.h);
      rb.mesh.position.set(r.x, 0, r.z);
      rb.mesh.rotation.y = r.h;
      if (RC.parkedGround) RC.parkedGround.pose(rb.mesh);
    });
    Object.keys(have).forEach(function (id) { removeRoadblock(have[id]); });
    time += 1 / 60;
    flashLights();
  }

  function init(s) {
    scene = s || null;
    buildGraph();
    buildDirectGrid();
  }

  function reset() {
    searching = state.searching = false;
    RC.policeSearch.clear();
    RC.policeSight.reset();
    lastSight.copy(playerPos() || new THREE.Vector3());
    releaseSignal();
    if (RC.arrest) RC.arrest.clear();
    clearCruisers();
    clearRoadblocks();
    RC.policeDispatch.reset();
    state.wanted = 0;
    suspect = 1; record = {}; assaults = {}; files = {}; seenAt = {}; turnedAt = 0;
    state.escapeSeenNear = false; escapeWait = 0;
    escapeTimer = 0;
    speedTimer = 0;
    takedownTimer = 0;
    if (RC.pursuitPit) RC.pursuitPit.reset();
    leadCar = null;
    threatUntil = -Infinity;
    wary = false;
    quiet = orderAt = 0;
    arrestHoldUntil = blockedUntil = 0;
    containing = false;
    stillSince = null;
    returnFireAt = 0;
    hideFireOfficer();
    clearFallen();
    clearFootOfficers();
    clearStreetShots();
    cooldowns = {};
    incidents = [];
    RC.crimeReports.clear();
    RC.garageSighting.reset();
    stopSiren();
    RC.airPursuit.reset();
  }

  function update(dt) {
    if (dt <= 0) return;
    if (RC.lanPopulation && RC.lanPopulation.guest()) return;
    time += dt;
    if (!graph) buildGraph();
    buildDirectGrid();
    if (!state.wanted) {
      Object.keys(record).some(function (seat) {
        if (record[seat] > 0 && Number(seat) !== suspect) turnTo(Number(seat));
        return state.wanted > 0;
      });
      if (!state.wanted) turnTo(1);
    }
    RC.crimeReports.update(time, dispatchReport);
    var pp = playerPos();
    if (!pp) return;
    var away = !!friend();
    clearAbandoned(pp);
    retireStoodDown();
    var actual = pp;
    pp = pursuitPoint(actual);
    yielding(dt, actual);
    // A pause in firing is not an opening while the pistol is still raised.
    if (!friend() && lastMuzzle && state.wanted && !RC.player.down && RC.weapons.state.aiming) {
      threatUntil = Math.max(threatUntil, time + 0.25);
      wary = true;
      var pistol = RC.player.heldPistol;
      if (!searching && pistol) lastMuzzle = pistol.userData.muzzle.getWorldPosition(new THREE.Vector3());
    }
    RC.garageSighting.update(dt);
    dispatch(actual);
    if (!away) checkSpeeding(dt);
    leftCar = findLeftCar();
    var target = cruisers.length ? pursuitTarget() : 0;
    easeHandbacks(dt);
    containDriver(pp);
    updateDirectModes(pp);
    updateTakedowns(dt, pp);
    steerCruisers(pp);
    steerAround(dt, pp, target);
    matchSpeeds(dt, pp, target);
    driveDirectCruisers(dt, pp, target);
    leaveDisabledCruisers();
    checkLingering(dt, pp);
    updateRoadblocks(dt, pp);
    if (RC.stingers) RC.stingers.update(dt, stingerChase(pp));
    flashLights();
    updateSiren(actual);
    updateEscape(dt, actual);
    watchOthers(dt);
    if (away !== !!friend()) return sweepDead();   /* turned to another: from the next frame */
    if (away) {
      if (searching) caught = 0;
      else checkFriendBusted(dt, actual);
    } else {
      if (!searching) checkBusted(actual);
      watchStreetShots();
      updateReturnFire(dt, pp);
    }
    sweepDead();
  }

  return {
    response: response, exceptional: exceptional,
    ownsCruiser: function (v) { return cruisers.indexOf(v) >= 0; },
    init: init,
    signal: signal,
    update: update,
    reset: reset,
    setWanted: setWanted,
    driveCruiser: driveCruiser,
    addStars: addStars,
    report: report,
    respawn: respawn,
    respondToCrew: respondToCrew,
    leaveCover: leaveCover,
    watches: watches, pardon: pardon,
    wantedOf: wantedOf, mood: mood, forget: forget, mirrorRoadblocks: mirrorRoadblocks,
    stars: function () { return wantedOf(1); },
    threatActive: threatActive,
    armed: armed,
    get wary() { return wary; },
    get surrendering() { return quiet >= YIELD_WAIT; },
    threaten: threaten,
    layDown: layDown,
    playerSiren: playerSiren, playerSirenSource: playerSirenSource,
    togglePlayerSiren: togglePlayerSiren,
    takeCruiser: takeCruiser, driveOff: driveOff, guarded: guarded, contest: contest, free: free, refusal: refusal,
    strikeOfficer: function (f, dx, dz) { tipFootOfficer(f, dx, dz, 0.8); },
    /* the cars still answering, and the officer covering an arrest with
       return fire: for shared events that put the force down */
    get cruisers() { return cruisers; },
    fireOfficerRoot: function () {
      return fireOfficer && fireOfficer.visible && fireOfficer.parent ? fireOfficer : null;
    },
    downFireOfficer: function (dx, dz) { if (fireOfficer) dropFireOfficer({ x: dx, z: dz }); },
    /* block cars stand outside the traffic list; the player can take them */
    get footOfficers() { return footOfficers; },
    get fallenOfficers() { return fallenOfficers; },
    get roadblocks() { return roadblocks; },
    state: state
  };
})();
