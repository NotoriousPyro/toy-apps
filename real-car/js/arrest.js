/* Arrest attempts run in live play. Only a completed, uninterrupted
 * cuff animation ends the pursuit.
 *
 * The officer walks to the door, orders the driver out, opens it and takes
 * hold of him. From there js/models/officer-ragdoll.js alone moves the
 * officer: the driver is out when the officer has pulled him out, and free
 * when the car pulls him out of the officer's hands. Once he has hold, on
 * foot (js/models/grapple.js) or at the door, the player breaks free only by
 * enough fresh presses in time (js/struggle-controls.js). It takes nothing
 * back: run.kept goes on from one attempt to the next until the player has
 * really got away. */
window.RC = window.RC || {};
RC.arrest = (function () {
  'use strict';
  var scene, officer, rig, cuffs, shadow, panel, caption;
  var cruiserDoor, driverDoor, run, pistol;
  var body, grip;              /* the officer's live body, and what he holds */
  var PACE = 2.35;             /* m/s: the officer walks */
  var ORDER_TIME = 1.55;       /* s he waits for the driver to step out */
  var PULL_EASY = 1.5, PULL_TIME = 2.3, PULL_HARD = 5.5;
                               /* s of steady pulling: he helps, does nothing, resists */
  var HOLD_TIME = 1.2, CUFF_TIME = 2;
  var FIGHTS = 0.7;            /* s one tap counts as resisting */
  var IDLE = 1.5;              /* s of doing nothing: he is giving up */
  var DROP_WAIT = 2;           /* s more of it before he puts his gun down */
  var FIRE_MEMORY = 4000;      /* ms a shot is still in the officer's ears */
  var GRIP = 2.6;              /* s of a sound hold before the cuffs come out */
  var PRESS = 0.14, EASE = 0.12;  /* what a press gets back, and a second loses */
  var LUNGE_FROM = 1;          /* m: he stops here on foot and goes for him */
  var DRIVE_OFF = 2, RUN_OFF = 2.5;   /* m/s: leaving him behind, by car and on foot */
  var GOT_AWAY = 6;            /* m: the next attempt starts from the beginning */
  var STAND = 0.53, DOOR_ROOM = 0.8;  /* m beside the car: he stands, and needs */
  var ARM_REACH = 1.05;        /* m: arm's distance for the arrest attempt */
  var WALK_GAP = 0.4;         /* m: how near a wall the officer walks */

  function ease(t) {
    t = Math.max(0, Math.min(1, t));
    return t * t * (3 - 2 * t);
  }

  function sound(name) {
    RC.audio.arrest(name);
  }

  function part(parent, color, w, h, d, x, y, z) {
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d),
      new THREE.MeshStandardMaterial({ color: color }));
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  var walk;                    /* the officer's feet, js/gait.js */

  function buildOfficer() {
    officer = RC.models.characters.officer() || RC.models.characters.pedestrian(0);
    rig = RC.pedestrians.rigWalker(officer);
    walk = RC.gait && RC.gait.make(rig, officer);
    officer.name = 'arrest-officer';
    officer.userData.victimType = 'officer';
    pistol = RC.models.pistol(null, true);
    pistol.rotation.x = -Math.PI / 2;
    pistol.position.copy(rig.palmR).add(new THREE.Vector3(0, 0.015, -0.075));
    rig.armR.add(pistol);
    pistol.userData.flash.userData.weaponEffect = true;
    pistol.visible = pistol.userData.flash.visible = false;
    body = RC.officerRagdoll.create(officer);
    officer.userData.onShot = function (info) {
      if (!run) return;
      if (run.source) run.source.officerDown = true;
      if (body) body.stop();
      /* Weapons owns the tipping motion. Transfer this very rig to the
         fallen list and allocate a fresh one only on the next stop. */
      RC.police.layDown(officer, rig, pistol, info);
      clear(true);
      officer = rig = pistol = body = null;
    };
    if (cuffs) {
      scene.add(officer);
      officer.visible = false;
      return;
    }
    cuffs = RC.models.handcuffs();
    cuffs.scale.setScalar(1.2);
    shadow = new THREE.Mesh(new THREE.CircleGeometry(0.37, 24),
      new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.31, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.scale.y = 0.62;
    scene.add(officer, shadow, cuffs);
  }

  /* Packed cars have a single shell. Clip only the driver opening,
     in door-local coordinates, on temporary copies of the body materials. */
  function openCabin(root, materials, planes) {
    var replaced = [];
    root.traverse(function (o) {
      if (!o.isMesh || !o.material.isMeshStandardMaterial || !/^body|glass|window/.test(o.name)) return;
      replaced.push({ mesh: o, original: o.material });
      var original = o.material;
      /* Keep the clipped shader programs alive between uses. Each door
         owns its copies, refreshed from the current vehicle every time. */
      var index = replaced.length - 1;
      var copy = materials[index];
      if (!copy || copy.type !== original.type) {
        if (copy) copy.dispose();
        materials[index] = original.clone();
      } else {
        copy.copy(original);
        copy.needsUpdate = true;
      }
      o.material = materials[index];
      /* Keep the sedan's tail-lamp mask off the surrounding paint. */
      o.material.onBeforeCompile = original.onBeforeCompile;
      o.material.clippingPlanes = planes;
      o.material.clipIntersection = true;
    });
    return function () {
      replaced.forEach(function (item) {
        item.mesh.material = item.original;
      });
    };
  }

  /* A steel push bumper with swept ends covers the rough leading edge
     of the packed cruiser in the close roadside shot. */
  var bumper;
  function buildBumper() {
    bumper = new THREE.Group();
    var steel = 0x252c32;
    part(bumper, 0x15191c, 1.06, 0.29, 0.15, 0, 0.61, -2.22);
    part(bumper, steel, 1.39, 0.17, 0.17, 0, 0.405, -2.235);
    part(bumper, steel, 1.02, 0.065, 0.08, 0, 0.72, -2.335);
    [-1, 1].forEach(function (side) {
      part(bumper, steel, 0.49, 0.18, 0.16, side * 0.755, 0.43, -2.03).rotation.y = -side * 1.14;
      part(bumper, 0x11161b, 0.085, 0.53, 0.15, side * 0.49, 0.54, -2.31);
    });
  }

  /* Lean the upper front edge back, along the windscreen. */
  function slope(mesh, z) {
    var vertices = mesh.geometry.attributes.position;
    for (var i = 0; i < vertices.count; i++) {
      if (vertices.getY(i) > 0 && vertices.getZ(i) < 0) vertices.setZ(i, z);
    }
  }

  function door(police) {
    var base = new THREE.Group();
    var pivot = new THREE.Group();
    base.add(pivot);
    var trim = 0x141b24;
    var materials = [];
    var restore;
    var closed;
    var vehicle;
    var planes = [0, 1, 2, 3, 4].map(function () { return new THREE.Plane(); });
    /* the opening goes with the car, also while it rolls */
    function cut() {
      [[1, 0, 0, -0.63], [0, -1, 0, closed ? 0.92 : 0.29], [0, 1, 0, -1.35],
        [0, 0, -1, 0], [0, 0, 1, -1.1]].forEach(function (p, i) {
        planes[i].setComponents(p[0], p[1], p[2], p[3]).applyMatrix4(base.matrixWorld);
      });
    }
    /* The sill and the front post show only in the open doorway. */
    var sill = part(base, trim, 0.88, 0.08, 1.1, 0.42, 0.31, 0.55);
    var far = part(base, trim, 0.06, 0.99, 1.1, 0.79, 0.82, 0.55);
    var post = part(base, trim, 0.76, 0.54, 0.12, 0.39, 0.61, 0.04);
    slope(far, 0.05);
    var wheel = new THREE.Mesh(new THREE.TorusGeometry(0.157, 0.02, 8, 24),
      new THREE.MeshStandardMaterial({ color: 0x303943 }));
    wheel.position.set(0.32, 0.9, 0.22);
    wheel.rotation.x = -0.54;
    base.add(wheel);
    var column = part(base, trim, 0.09, 0.1, 0.22, 0.32, 0.89, 0.13);
    var seat = part(base, 0x273340, 0.53, 0.55, 0.16, 0.36, 0.75, 0.87);
    seat.rotation.x = 0.17;
    part(seat, 0x374653, 0.29, 0.16, 0.15, 0, 0.35, 0);
    part(seat, 0x263038, 0.54, 0.14, 0.61, 0, -0.23, -0.26);
    var panel = new THREE.Group();
    pivot.add(panel);
    var paint = part(panel, police ? 0xe7ecf0 : 0x9e2a2b, 0.074, 0.62, 1.11, -0.04, 0.62, 0.55);
    part(panel, trim, 0.028, 0.50, 1.04, 0.008, 0.65, 0.55);
    /* The top of the window follows the roof and the sloped A-pillar. */
    var frame = new THREE.Group();
    pivot.add(frame);
    frame.position.set(-0.04, 0.92, 0);
    frame.rotation.z = -0.37;
    var glass = part(frame, 0x6389a1, 0.02, 0.42, 1.03, 0, 0.21, 0.55);
    slope(glass, -0.2);
    glass.material.transparent = true;
    glass.material.opacity = 0.32;
    part(frame, trim, 0.046, 0.04, 0.78, 0, 0.43, 0.71);
    part(frame, trim, 0.05, 0.54, 0.04, 0, 0.21, 0.18).rotation.x = 0.65;
    part(frame, trim, 0.05, 0.44, 0.04, 0, 0.21, 1.08);
    part(panel, 0xb7bcc1, 0.038, 0.042, 0.18, -0.086, 0.82, 0.9);
    scene.add(base);
    return {
      /* side: -1 the driver's door, 1 the one across from it */
      place: function (mesh, pos, heading, width, side, color) {
        vehicle = mesh;
        base.position.copy(pos).add(offset(heading, side * width, -0.89));
        base.rotation.y = heading;
        base.scale.x = -side;
        wheel.visible = column.visible = side < 0;
        base.updateMatrixWorld(true);
        if (restore) cut();
        if (color) paint.material.color.copy(color);
      },
      open: function (t, seated) {
        base.visible = t > 0 || !!seated;
        /* Retain the original painted body until the hinge starts moving. */
        var windowOnly = seated && !t;
        if (base.visible && (!restore || closed !== !!windowOnly)) {
          if (restore) restore();
          closed = !!windowOnly;
          panel.visible = sill.visible = post.visible = !closed;
          cut();
          restore = openCabin(vehicle, materials, planes);
        }
        if (!base.visible && restore) {
          restore();
          restore = null;
          vehicle = null;
        }
        pivot.position.x = 0.115 * (1 - t);
        pivot.rotation.y = -1.16 * t;
      }
    };
  }

  function offset(heading, x, z) {
    return new THREE.Vector3(x, 0, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), heading);
  }

  function face(from, to) {
    return Math.atan2(from.x - to.x, from.z - to.z);
  }

  /* Walk around the stopping cars, including a cruiser facing across
     the road, and around the buildings. Connect clear segments between
     their padded corners. Null when no way leads there. */
  function approach(start, end, walls, cruiser, target, heading, width, length) {
    var points = [start, end];
    var cars = [];
    /* Nearer to a wall than usual only where he starts or ends there. */
    var houses = walls.filter(function (wall) { return wall.solid; }).map(function (wall) {
      return { wall: wall, gap: Math.max(0, Math.min(WALK_GAP,
        outside(wall, start) - 0.02, outside(wall, end) - 0.02)) };
    });
    houses.forEach(function (h) {
      var place = h.wall.inverse.clone().invert();
      [-1, 1].forEach(function (side) {
        [-1, 1].forEach(function (dir) {
          var corner = new THREE.Vector3(side * (h.wall.x + h.gap + 0.05), 0,
            dir * (h.wall.z + h.gap + 0.05)).applyMatrix4(place);
          corner.y = start.y;
          points.push(corner);
        });
      });
    });
    function car(center, yaw, w, l) {
      cars.push({ center: center, yaw: yaw, w: w, l: l });
      [-1, 1].forEach(function (side) {
        [-1, 1].forEach(function (dir) {
          points.push(center.clone().add(offset(yaw, side * (w + 0.08), dir * (l + 0.08))));
        });
      });
    }
    if (cruiser) {
      if (!cruiser.userData.onFoot) car(cruiser.position, cruiser.rotation.y, 1.16, 2.55);
      car(target, heading, width + 0.18, length + 0.18);
    }
    function clear(a, b) {
      return houses.every(function (h) {
        var from = a.clone().applyMatrix4(h.wall.inverse);
        return enters(h.wall, from, b.clone().applyMatrix4(h.wall.inverse).sub(from), h.gap) === 1;
      }) && cars.every(function (c) {
        var local = new THREE.Matrix4().makeRotationY(-c.yaw);
        var p = a.clone().sub(c.center).applyMatrix4(local);
        var q = b.clone().sub(c.center).applyMatrix4(local);
        var box = new THREE.Box3(new THREE.Vector3(-c.w, -3, -c.l),
          new THREE.Vector3(c.w, 3, c.l));
        var ray = new THREE.Ray(p, q.clone().sub(p).normalize());
        var hit = ray.intersectBox(box, new THREE.Vector3());
        return !hit || hit.distanceTo(p) > q.distanceTo(p);
      });
    }
    var cost = points.map(function () { return Infinity; });
    var prev = [], visited = [];
    cost[0] = 0;
    for (;;) {
      var next = -1, best = Infinity;
      for (var i = 0; i < points.length; i++) {
        if (!visited[i] && cost[i] < best) { best = cost[i]; next = i; }
      }
      if (next < 0 || next === 1) break;
      visited[next] = true;
      for (var j = 0; j < points.length; j++) {
        var d = best + points[next].distanceTo(points[j]);
        if (d < cost[j] && clear(points[next], points[j])) {
          cost[j] = d;
          prev[j] = next;
        }
      }
    }
    /* Squeezed against a car, he brushes past it, but never through a wall. */
    if (cost[1] === Infinity) return cruiser ? approach(start, end, walls) : null;
    var path = new THREE.CurvePath();
    var route = [end];
    for (var node = prev[1]; node; node = prev[node]) route.unshift(points[node]);
    route.unshift(start);
    for (var k = 1; k < route.length; k++) path.add(new THREE.LineCurve3(route[k - 1], route[k]));
    return path;
  }

  /* ---- the struggle ---- */

  function playerFigure() { return scene.getObjectByName('player-kid'); }

  /* Fresh effort against the hold. From behind he has less to push against,
     and a press hard on the last has had no time to gather strength. */
  function struggle() {
    var r = run;
    if (!r || r.phase === 'release' || r.clicked) return;
    var yaw = RC.player.state.heading, to = officer.position.clone().sub(RC.player.state.pos);
    var front = !r.foot || -Math.sin(yaw) * to.x - Math.cos(yaw) * to.z > 0;
    var gathered = Math.max(0.3, Math.min(1, (r.clock - r.pressed) / 0.3));
    var slip = r.hold ? r.hold.state.slip : 0;
    r.pressed = r.clock;
    r.pulse = 1;
    r.escape = Math.min(1, r.escape + PRESS * (front ? 1 : 0.75) * gathered * (1 + 0.5 * slip));
    r.choice = 'resist';
    r.fought = r.tugAt = r.clock;
  }

  /* While he is held: the struggle prompt. */
  function contest(on) {
    var controls = RC.struggleControls;
    if (!controls) return;
    if (on && !controls.active) {
      panel.hidden = true;
      controls.show(struggle);
    } else if (!on && controls.active) {
      controls.hide();
      panel.hidden = false;
    }
    if (on) controls.update(run.escape);
  }

  /* Out of the hands: no new hold until he has found his feet again. */
  function slipFree(r) {
    r.cool = 2.5;
    r.kept.hold = r.kept.cuff = 0;
    if (r.hold) r.hold.release();
    breakAway(r);
  }

  /* Both hands up, k from 0 to 1, the gun out of sight. player.js poses him
     anew each frame, except for the sideways turn of the arms. */
  function handsUp(k) {
    var figure = playerFigure(), rig = {};
    if (!figure) return;
    var names = { spine: 'spine', armL: 'arm-l', armR: 'arm-r', elbowL: 'elbow-l', elbowR: 'elbow-r',
      legR: 'leg-r', kneeR: 'knee-r' };
    for (var key in names) rig[key] = figure.getObjectByName(names[key]);
    if (!rig.armL) return;
    if (k > 0) {
      var gun = figure.getObjectByName('held-pistol');
      if (gun) gun.visible = false;
      [rig.armL, rig.armR, rig.elbowL, rig.elbowR].forEach(function (b) { b.rotation.y = 0; });
      RC.pedestrians.handsUp(rig, k, k);
    } else {
      [rig.armL, rig.armR, rig.elbowL, rig.elbowR, rig.spine].forEach(function (b) { b.rotation.z = 0; });
    }
  }

  /* The officer's bones as built, for the grapple or a pose to start from. */
  function rest() {
    if (walk) walk.rest();
    [rig.spine, rig.legL, rig.legR, rig.kneeL, rig.kneeR, rig.armL, rig.armR,
      rig.elbowL, rig.elbowR].forEach(function (b) { if (b) b.rotation.set(0, 0, 0); });
  }

  function takeInArms(r) {
    var figure = playerFigure();
    if (!RC.grapple || !figure || r.hold) return;
    rest();
    r.hold = RC.grapple.create(officer, figure);
    r.held = false;
  }

  /* Before the player and the officer are posed for this frame. */
  function unpose() {
    if (run && run.hold) run.hold.restore();
  }

  /* After it: the grapple's arms over both, and the raised hands. */
  function pose(dt) {
    var r = run;
    if (!r) return;
    r.pulse = Math.max(0, r.pulse - dt * 4);
    if (r.hold) {
      var st = r.hold.update(dt, r.atDoor ? { body: body, seated: 1 - r.kept.pull, effort: r.pulse } :
        { effort: r.pulse });
      var ground = floorUnder(officer.position);
      if (!r.atDoor) officer.position.y = ground;
      shadow.position.set(officer.position.x, ground + 0.025, officer.position.z);
      if (st.done) r.hold = null;
    }
    var up = r.foot && r.choice === 'comply' && r.phase !== 'release' && r.phase !== 'cuffs';
    r.hands = Math.max(0, Math.min(1, r.hands + (up ? 2.5 : -4) * dt));
    var k = r.phase === 'cuffs' ? r.cuffHands * (1 - ease(r.taken * 1.4)) : ease(r.hands);
    /* player.js shows him putting the gun down until hands are on him */
    var own = RC.player.surrendering && !r.hold && r.phase !== 'cuffs';
    if (!own && (k > 0 || r.handsShown)) handsUp(k);
    var order = 'Police: drop your weapon! Stay still';
    var down = 'Police! Come downstairs with your hands up';
    if (houseOf(r) && RC.homes.upstairs() && r.choice !== 'resist' && r.phase !== 'exit') {
      if (caption.textContent !== down) caption.textContent = down;
    } else if (caption.textContent === down) {
      caption.textContent = 'Stay still to surrender';
    } else if (awaitsGun(r) && r.choice === 'comply' && r.phase !== 'exit') {
      if (caption.textContent !== order) caption.textContent = order;
    } else if (caption.textContent === order && r.choice !== 'resist') {
      caption.textContent = 'Stay still to surrender';
    }
    r.handsShown = k > 0;
  }

  /* What he is seen to do. Looking about, a stick that drifts and being
     pushed are nothing. */
  function action(r, control, input) {
    var weapons = RC.weapons, stick = input.touch && input.touch.stick;
    if (weapons.shotAgeMs < FIRE_MEMORY) return 'fire';
    /* any raised gun ends it; only one on them is remembered as a threat */
    if (weapons.state.aiming && !RC.combatInput.unarmed) return atPolice(r) ? 'aim' : 'raise';
    if (RC.combatInput.attackAge < 1000) return 'strike';
    if (control.throttle || control.brake ||
        (r.foot && (control.steer || (stick && Math.hypot(stick.x, stick.y) > 0.35)))) return 'move';
    return null;
  }

  /* Whether the gun points at the officer or their car. */
  function atPolice(r) {
    var cam = RC.camera.camera, look = cam.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
    return [officer.position, r.cruiser.position].some(function (at) {
      var to = at.clone().sub(RC.player.state.pos).setY(0);
      return to.length() < 40 && to.normalize().dot(look) > 0.9;
    });
  }

  /* He resists: with the pedals, his legs, his fists or his gun. */
  function fight(r) {
    if (r.choice !== 'resist' || r.clock - r.fought > FIGHTS) {
      r.shouted = -9;
    }
    if (r.clock - r.shouted > 3 && r.phase !== 'exit' && r.phase !== 'cuffs') {
      r.shouted = r.clock;
      r.shouts = (r.shouts || 0) + 1;
      say(r.shouts % 3 || r.foot ? 'resist.1' : 'pullOut.3');
    }
    r.choice = 'resist';
    r.fought = r.clock;
    r.idle = 0;
  }

  function say(line) {
    caption.textContent = RC.data.arrestDialogue.lines['arrest.' + line].text;
  }

  function buildPanel() {
    panel = document.createElement('div');
    panel.id = 'arrest';
    panel.style.cssText = 'position:fixed;z-index:35;left:50%;transform:translateX(-50%);' +
      'width:min(340px,54vw);pointer-events:none;text-align:center;color:white';
    caption = document.createElement('div');
    caption.style.cssText = 'position:relative;margin:0 auto;padding:6px;width:fit-content;max-width:100%;' +
      'background:#08121ded;border-radius:9px;font:600 clamp(14px,2.2vh,20px)/1.3 sans-serif';
    panel.appendChild(caption);
    document.body.appendChild(panel);
  }

  /* Footprints of the buildings around the scene, with what turns a point
     in the world into one in the frame of the building. */
  function wallsNear(pos) {
    var world = RC.core.scene.getObjectByName('world'), walls = [];
    if (!world) return walls;
    world.updateMatrixWorld(true);
    world.traverse(function (o) {
      var size = o.userData.size;
      if (!size || !(size.height > 2.5) || !(Math.min(size.x, size.z) > 3) ||
          o.userData.wheels !== undefined || o.name.indexOf('tree') === 0) return;
      var at = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
      if (Math.hypot(at.x - pos.x, at.z - pos.z) > Math.hypot(size.x, size.z) / 2 + 25) return;
      walls.push({ x: size.x / 2, z: size.z / 2, solid: !/^(hill-ridge|prop-plane)$/.test(o.name), inverse: o.matrixWorld.clone().invert() });
    });
    return walls;
  }

  /* How far a point is from the footprint; below 0 it is inside. */
  function outside(wall, point) {
    var p = point.clone().applyMatrix4(wall.inverse);
    return Math.max(Math.abs(p.x) - wall.x, Math.abs(p.z) - wall.z);
  }

  /* Where a way, in the wall's own frame, comes within gap of the
     footprint: 0 to 1, and 1 when it never does. */
  function enters(wall, from, way, gap) {
    var enter = 0, leave = 1;
    ['x', 'z'].forEach(function (axis) {
      var half = wall[axis] + gap;
      if (Math.abs(way[axis]) < 1e-6) {
        if (Math.abs(from[axis]) > half) leave = -1;
        return;
      }
      var t1 = (-half - from[axis]) / way[axis], t2 = (half - from[axis]) / way[axis];
      enter = Math.max(enter, Math.min(t1, t2));
      leave = Math.min(leave, Math.max(t1, t2));
    });
    return enter < leave ? enter : 1;
  }

  /* How much of the way from a to b is free of walls, 0 to 1. The camera
     keeps WALL_GAP from them, or less when the scene itself is closer. */
  var WALL_GAP = 0.35;
  function freeWay(walls, a, b) {
    return walls.reduce(function (free, wall) {
      var from = a.clone().applyMatrix4(wall.inverse);
      var way = b.clone().applyMatrix4(wall.inverse).sub(from);
      var out = Math.max(Math.abs(from.x) - wall.x, Math.abs(from.z) - wall.z);
      if (out <= 0) {              /* the scene is inside this one: see out */
        way.add(from);
        return Math.abs(way.x) < wall.x + WALL_GAP && Math.abs(way.z) < wall.z + WALL_GAP ?
          Math.min(free, 0.01) : free;
      }
      return Math.min(free, enters(wall, from, way, Math.min(WALL_GAP, out * 0.8)));
    }, 1);
  }

  /* A place out of the walls, moved the shortest way to their outside. */
  function outOfWalls(walls, point) {
    walls.forEach(function (wall) {
      if (!wall.solid || outside(wall, point) > 0.1) return;
      var p = point.clone().applyMatrix4(wall.inverse);
      var axis = Math.abs(p.x) - wall.x > Math.abs(p.z) - wall.z ? 'x' : 'z';
      p[axis] = (p[axis] < 0 ? -1 : 1) * (wall[axis] + 0.1);
      p.applyMatrix4(wall.inverse.clone().invert());
      point.x = p.x;
      point.z = p.z;
    });
    return point;
  }

  /* The way from a place to arm's reach of the player on foot, first to
     the side turned away from his car: around the walls, and into a
     building only through an opening. Null when nobody gets to him. */
  function reach(from, subject, walls, cruiser) {
    var car = RC.car.state, ps = RC.player.state;
    var mesh = ps.car && ps.car.mesh;
    var length = mesh && mesh.userData.size ? mesh.userData.size.z / 2 : 2.24;
    var first = Math.atan2(subject.x - car.pos.x, subject.z - car.pos.z);
    var around = walls.filter(function (wall) { return wall.solid && outside(wall, subject) > 0; });
    var into = walls.filter(function (wall) { return wall.solid && outside(wall, subject) <= 0; });
    var ends = [];
    if (into.length) {
      var inside = subject.clone().applyMatrix4(into[0].inverse), place = into[0].inverse.clone().invert();
      ['x', 'z'].forEach(function (axis) {
        [-1, 1].forEach(function (side) {
          var door = inside.clone();
          door[axis] = side * (into[0][axis] + WALK_GAP);
          door.applyMatrix4(place).setY(from.y);
          ends.push(door);
        });
      });
      ends.sort(function (a, b) { return a.distanceTo(subject) - b.distanceTo(subject); });
    } else {
      [0, 1, -1, 2, -2, 3, -3, 4].forEach(function (turn) {
        var angle = first + turn * Math.PI / 4;
        ends.push(new THREE.Vector3(subject.x + Math.sin(angle) * (LUNGE_FROM - 0.02), from.y,
          subject.z + Math.cos(angle) * (LUNGE_FROM - 0.02)));
      });
    }
    for (var i = 0; i < ends.length; i++) {
      var end = ends[i];
      if (walls.some(function (wall) { return wall.solid && outside(wall, end) < 0.25; })) continue;
      if (!into.length && freeWay(around, subject, end) < 1) continue;
      if (RC.weapons.policeCover(end.clone().setY(end.y + 1.05),
        subject.clone().setY(subject.y + 1.05), cruiser)) continue;
      var path = approach(from, end, walls, cruiser, car.pos, car.heading, 0.92, length);
      if (!path) continue;
      if (into.length && end.distanceTo(subject) > LUNGE_FROM - 0.02) {
        var near = end.clone().sub(subject).setY(0).setLength(LUNGE_FROM - 0.02).add(subject).setY(from.y);
        path.add(new THREE.LineCurve3(end, near));
        end = near;
      }
      return { path: path, end: end };
    }
    return null;
  }

  /* Where the camera stands, as [across, behind] of the scene's heading:
     the usual place, else the first one with a free view of the whole
     beat, else the one that is free the furthest. */
  function chooseView(walls, points, angle, side, distance, nearCar) {
    var near = [[side, 0.36], [side, -0.36]], far = [[-side, 0.36], [-side, -0.36]];
    /* along the car, also through a narrow gap between it and a wall */
    var ends = [[side * 0.35, 1], [side * 0.35, -1], [side * 0.05, 1], [side * 0.05, -1]];
    /* a car beside the scene would stand in the view from its side */
    var views = nearCar ? near.concat(ends, far) :
      [near[0], far[0], near[1], far[1]].concat(ends);
    var best = views[0], most = -1;
    views.forEach(function (view) {
      var way = offset(angle, view[0] * distance, view[1] * distance);
      var free = points.reduce(function (min, point) {
        return Math.min(min, freeWay(walls, point, point.clone().add(way)));
      }, 1);
      if (free > most) { most = free; best = view; }
    });
    return best;
  }

  function placePanel() {
    var low = run.phase === 'cuffs';
    var short = !low && window.innerHeight <= 500 && window.innerWidth > window.innerHeight;
    panel.style.top = low ? 'auto' : short ? '14%' : '16%';
    panel.style.bottom = low ? '2%' : 'auto';
    panel.style.left = short ? '56.5%' : '50%';
    panel.style.width = short ? '37%' : 'min(340px,54vw)';
  }

  function beat(name, duration, line) {
    run.phase = name;
    run.view = null;
    run.elapsed = 0;
    run.duration = duration;
    placePanel();
    if (name === 'cuffs') caption.textContent = 'Cuffing…';
    else if (run.choice === 'comply') caption.textContent = 'Stay still to surrender';
    else if (line) say(line);
  }

  function prepare() {
    if (!officer) {
      scene = RC.core.scene;
      buildOfficer();
      if (panel) return;
      buildBumper();
      cruiserDoor = door(true);
      driverDoor = door(false);
      buildPanel();
      panel.hidden = true;
      officer.visible = shadow.visible = cuffs.visible = false;
      cruiserDoor.open(0);
      driverDoor.open(0);
    }
  }

  /* Draw the skinned actors and both clipped paint variants in the hidden
     startup frame. Building the geometry alone leaves shaders cold. One
     kind a call - the officer, then the cruiser, then the cut paint - so
     that the menu answers between them; true while there is more. */
  var warmed = 0;
  function warmUp(cam) {
    if (officer && !warmed) return false;
    var stage = warmed++;
    if (stage > 2) return false;
    prepare();
    var renderer = RC.core.renderer, clipping = renderer.localClippingEnabled;
    var car = RC.car.state, cruiser = RC.models.vehicles.cruiser();
    var player = scene.getObjectByName('player-kid');
    var saved = player && player.position.clone();
    var visible = player && player.visible;
    var sideView = cam.clone();
    sideView.position.copy(car.pos).add(offset(car.heading, -4, 1.4));
    sideView.position.y += 1.84;
    sideView.lookAt(car.pos.x, car.pos.y + 0.89, car.pos.z);
    cruiser.position.copy(car.pos);
    cruiser.rotation.y = car.heading;
    if (stage) scene.add(cruiser);
    renderer.localClippingEnabled = stage === 2;
    officer.position.copy(car.pos);
    /* The side view also reveals double-sided mission rings. Draw both
       faces here to warm their transparent front and back passes. */
    shadow.material.side = THREE.DoubleSide;
    shadow.position.copy(car.pos);
    cuffs.position.copy(officer.position);
    officer.visible = shadow.visible = cuffs.visible = true;
    if (player) {
      player.position.copy(car.pos);
      player.visible = true;
    }
    if (stage === 2) {
      cruiserDoor.place(cruiser, car.pos, car.heading, 0.94, -1);
      driverDoor.place(RC.car.mesh, car.pos, car.heading, 0.92, -1);
    }
    try {
      if (stage === 2) {
        cruiserDoor.open(1);
        driverDoor.open(1);
      }
      renderer.render(scene, sideView);
    } finally {
      driverDoor.open(0);
      cruiserDoor.open(0);
      renderer.localClippingEnabled = clipping;
      shadow.material.side = THREE.FrontSide;
      shadow.material.needsUpdate = true;
      scene.remove(cruiser);
      cruiser.traverse(function (o) {
        if (o.geometry) o.geometry.dispose();
        [].concat(o.material || []).forEach(function (m) { m.dispose(); });
      });
      officer.visible = shadow.visible = cuffs.visible = false;
      if (player) {
        player.position.copy(saved);
        player.visible = visible;
      }
    }
    return stage < 2;
  }

  /* Every car that stands around the scene, as a footprint like a wall. */
  function carsNear(pos, except) {
    var meshes = [], world = RC.core.scene.getObjectByName('world');
    if (world) world.traverse(function (o) {
      if (o.userData.wheels !== undefined && o.userData.size) meshes.push(o);
    });
    RC.traffic.vehicles.concat(RC.traffic.wrecks || [], RC.player.props || []).forEach(function (v) {
      if (v && v.mesh && (!v.dead || v.wreck)) meshes.push(v.mesh);
    });
    if (RC.player.state.mode === 'foot') meshes.push(RC.car.mesh);
    return meshes.filter(function (mesh, i) {
      return mesh !== except && meshes.indexOf(mesh) === i;
    }).map(footprint).filter(function (c) {
      return Math.hypot(c.at.x - pos.x, c.at.z - pos.z) < 12;
    });
  }

  function footprint(mesh) {
    var size = mesh.userData.size || { x: 1.84, z: 4.48 };
    mesh.updateWorldMatrix(true, false);
    var at = new THREE.Vector3(), turn = new THREE.Quaternion(), scale = new THREE.Vector3();
    mesh.matrixWorld.decompose(at, turn, scale);
    return { at: at, x: size.x / 2, z: size.z / 2, solid: true,
      inverse: new THREE.Matrix4().compose(at, turn, new THREE.Vector3(1, 1, 1)).invert() };
  }

  /* Free ground beside a car (m, up to 1.3) where its front door swings
     and somebody stands behind it. */
  function roomBeside(things, pos, heading, width, side) {
    for (var out = 0.1; out < 1.35; out += 0.1) {
      var free = [-0.6, 0, 0.5, 0.95].every(function (z) {
        var at = pos.clone().add(offset(heading, side * (width + out), z));
        return things.every(function (thing) { return !thing.solid || outside(thing, at) > 0; });
      });
      if (!free) return out - 0.1;
    }
    return 1.3;
  }

  /* The driver's side (-1), or the other one when only that has room. */
  function doorSide(things, pos, heading, width) {
    var room = roomBeside(things, pos, heading, width, -1);
    if (room >= DOOR_ROOM) return { side: -1, room: room };
    var across = roomBeside(things, pos, heading, width, 1);
    return across > room ? { side: 1, room: across } : { side: -1, room: room };
  }

  /* Where he goes from `from` to take hold of the player as he is now.
     Null when no way leads there. */
  /* The middle of the car as it shows: beside where it stood if it lies over. */
  function carAt(r) {
    var car = RC.car.state;
    return r.off ? car.pos.clone().add(offset(car.heading, r.off, 0)) : car.pos;
  }

  /* The house the player is in. Its box stands for its outer walls and is
     no wall between two people who are both inside it. */
  function houseOf(r) { return r.foot && RC.homes && RC.homes.active || null; }

  function indoors(home, point) {
    var size = home.shell.userData.size;
    var at = home.shell.worldToLocal(point.clone());
    return Math.abs(at.x) < size.x / 2 && Math.abs(at.z) < size.z / 2;
  }

  /* What can stand between two people when one of them is in the house, or
     null when the other is still out of it. */
  function wallsBetween(home, walls, from, subject) {
    if (!indoors(home, from)) return null;
    return walls.filter(function (wall) { return outside(wall, subject) > 0; });
  }

  /* The floor under an officer: the room's, once he is in the house. */
  function floorUnder(pos) {
    var home = RC.homes && RC.homes.active;
    return home && indoors(home, pos) ? home.shell.userData.floorY :
      RC.car.groundHeight(pos.x, pos.z);
  }

  /* He comes in by the front door, never through a wall. With the player
     upstairs he gets as far as the hall and calls from there. */
  function planIndoors(r, home, from) {
    var size = home.shell.userData.size, front = home.front;
    var target = RC.player.state.pos.clone();
    function spot(z) {
      return home.shell.localToWorld(new THREE.Vector3(front.x, 0, z)).setY(from.y);
    }
    var porch = spot(Math.max(front.z + 0.9, size.z / 2 + 0.4)), hall = spot(front.z - 0.9);
    var inside = indoors(home, from), start = inside ? from : hall;
    var end = hall;
    if (!RC.homes.upstairs()) {
      var back = start.clone().sub(target).setY(0);
      if (back.length() < 0.1) back.set(0, 0, 1);
      end = target.clone().add(back.setLength(Math.min(0.78, back.length()))).setY(from.y);
    }
    var path = new THREE.CurvePath();
    if (!inside) {
      var way = approach(from, porch, r.walls, r.cruiser, carAt(r), RC.car.state.heading, 0.92, 2.24);
      if (!way) return null;
      way.curves.forEach(function (c) { path.add(c); });
      path.add(new THREE.LineCurve3(porch, hall));
    }
    path.add(new THREE.LineCurve3(start, end));
    return { path: path, end: end, target: target, heading: face(target, start), covered: false,
      porch: porch };
  }

  function plan(r, from) {
    var home = houseOf(r);
    if (home) return planIndoors(r, home, from);
    var car = RC.car.state;
    var target = (r.foot ? RC.player.state.pos : carAt(r)).clone();
    var heading = r.foot ? face(target, from) : car.heading;
    var mesh = r.mesh, cover = null, end;
    if (r.foot) {
      heading = face(target, r.cruiser.position.distanceTo(target) > 0.1 && !r.kept.order ?
        r.cruiser.position : from);
      end = target.clone().add(offset(heading, 0, r.choice === 'comply' ? -0.78 : -LUNGE_FROM));
      /* Stop short of cover instead of walking around a hiding player. */
      cover = RC.weapons.policeCover(from.clone().setY(from.y + 1.05),
        target.clone().setY(target.y + 1.05), r.cruiser);
    } else {
      end = r.access ? r.access.helper.clone() :
        outOfWalls(r.walls, target.clone().add(offset(heading, r.side * (r.width + STAND), 0.77)));
    }
    if (cover) {
      heading = face(target, from);
      end.copy(from).addScaledVector(target.clone().sub(from).normalize(), Math.max(0, cover.distance - 1));
    }
    var length = mesh && mesh.userData.size ? mesh.userData.size.z / 2 : 2.24;
    var path = from.distanceTo(end) < 0.5 ? new THREE.LineCurve3(from, end) :
      approach(from, end, r.walls, r.cruiser, carAt(r), car.heading, r.foot ? 0.92 : r.width, length);
    /* His own car may stand between them there: come from another side. */
    if (r.foot && !cover && RC.weapons.policeCover(end.clone().setY(target.y + 1.05),
      target.clone().setY(target.y + 1.05), r.cruiser)) {
      var other = reach(from, target, r.walls, r.cruiser);
      path = other && other.path;
      if (other) end = other.end;
    }
    if (!path || (cover && !reach(end, target, r.walls, r.cruiser))) return null;
    return { path: path, end: end, target: target, heading: heading, covered: !!cover };
  }

  function start(cruiser, source, release, retry) {
    if (run && !retry) return false;
    /* Fighting back always blocks the attempt: while the player is an
       active threat (police.js risk analysis) no arrest scene starts. */
    if (RC.police && typeof RC.police.threatActive === 'function' &&
        RC.police.threatActive()) return;
    var ps = RC.player.state, car = RC.car.state;
    var foot = ps.mode === 'foot';
    /* a wreck still turning over is not to be walked up to */
    if (!foot && RC.vehicleRoll.moving((ps.car && ps.car.mesh) || RC.car.mesh)) return false;
    var mesh = ps.car && ps.car.mesh;
    var h = cruiser.rotation.y, walker = !!cruiser.userData.onFoot;
    /* on its side or roof there is no door to open and no seat to show */
    var lie = !foot && RC.vehicleRoll.lie(mesh || RC.car.mesh);
    var actual = foot ? ps.pos : lie ? car.pos.clone().add(offset(car.heading, lie.off, 0)) : car.pos;
    var r = { source: source, release: release, foot: foot, mesh: mesh, cruiser: cruiser, walker: walker,
      bike: mesh && mesh.name === 'motorbike',
      lying: !!lie, off: lie ? lie.off : 0,
      width: lie ? lie.half : mesh && mesh.userData.size ? mesh.userData.size.x / 2 : 0.92,
      walls: wallsNear(actual), choice: null, idle: 0, side: -1, out: -1, most: 1,
      clock: 0, fought: -9, tugAt: -9, fled: 0, planned: 0, steps: 0,
      escape: 0, pressed: -9, pulse: 0, cool: 0, hands: 0, cuffHands: 0, taken: 0,
      kept: retry && run.kept || { order: 0, door: 0, pull: 0, hold: 0, cuff: 0 } };
    if (!foot) {
      var things = r.walls.concat(carsNear(actual, mesh || RC.car.mesh));
      if (!walker) things.push(footprint(cruiser));
      var way = doorSide(things, actual, car.heading, r.width);
      r.side = way.side;
      if (lie) {
        r.access = RC.vehicleEntry.opening(mesh, r.side);
        if (!r.access) return false;
        r.side = r.access.out;
      }
      /* the door opens as far as there is room for its edge */
      r.most = Math.min(1, Math.asin(Math.min(1, way.room / 1.12)) / 1.16);
      if (r.kept.side !== r.side) r.kept.door = 0;
      r.kept.side = r.side;
    }
    if (!walker) {
      r.out = retry ? run.out : doorSide(r.walls.concat(carsNear(cruiser.position, cruiser),
        footprint(mesh || RC.car.mesh)), cruiser.position, h, 0.94).side;
    }
    var from = retry ? officer.position.clone() : outOfWalls(r.walls, walker ? cruiser.position.clone() :
      cruiser.position.clone().add(offset(h, r.out * 1.48, 0.19)));
    var to = plan(r, from);
    if (!to) return false;
    prepare();
    if (!retry) officer.rotation.set(0, 0, 0);
    if (source) source.officerOut = { pistol: pistol, flash: 0 };
    officer.userData.shotDown = false;
    officer.userData.weaponTarget = 'person';
    var renderer = RC.core.renderer;
    r.clipping = retry ? run.clipping : renderer.localClippingEnabled;
    renderer.localClippingEnabled = true;
    run = Object.assign(r, to);
    // The grip targets standing shoulders, including on a second approach.
    if (foot) RC.player.clearCrouch();
    r.start = from;
    /* A walker may be standing right beside their parked car. Film
       from the open side, away from its roof and windows. */
    var aside = offset(r.heading, 1, 0);
    r.cameraSide = foot ? (aside.dot(car.pos.clone().sub(r.target)) < 0 ? 1 : -1) : r.side;
    r.nearCar = !foot || car.pos.distanceTo(r.target) < 4;
    r.contact = r.target.clone();
    var player = scene.getObjectByName('player-kid');
    r.leftArm = player && player.getObjectByName('arm-l');
    r.rightArm = player && player.getObjectByName('arm-r');
    if (!foot) {
      /* A torn-off door leaves its hidden hinge on the sedan. */
      var hinge = mesh && mesh.getObjectByName(r.side < 0 ? 'doorLeft' : 'doorRight');
      r.missingDoor = hinge && !hinge.visible;
      if (mesh) mesh.traverse(function (o) {
        if (o.isMesh && o.name === 'body-paint') r.paint = o.material.color;
      });
      r.paint = r.paint || new THREE.Color(0x343d48);
      placeDoor(r);
    }
    if (!walker) {
      cruiser.add(bumper);
      cruiserDoor.place(cruiser, cruiser.position, h, 0.94, r.out);
    }
    driverDoor.open(0);
    cruiserDoor.open(0);
    officer.visible = shadow.visible = !!retry;
    cuffs.visible = false;
    panel.hidden = false;
    window.addEventListener('resize', placePanel);
    if (retry || walker) {
      officer.position.copy(from);
      officer.visible = shadow.visible = true;
      beat('walk', Math.max(0.05, r.path.getLength() / PACE), foot ? 'foot.2' : 'approach.2');
    } else {
      sound('doorOpen');
      beat('exit', 1.35, foot ? 'foot.1' : 'approach.1');
    }
    return true;
  }

  function hasDoor(r) { return !r.foot && !r.bike && !r.lying && !r.missingDoor; }

  function placeDoor(r) {
    var car = RC.car.state;
    if (hasDoor(r)) driverDoor.place(r.mesh || RC.car.mesh, car.pos, car.heading, r.width, r.side, r.paint);
  }

  /* The player has moved: walk on to where he is now, from his own feet. */
  function follow(r) {
    var to = plan(r, officer.position.clone());
    if (!to) return breakAway(r);
    Object.assign(r, to);
    r.planned = r.clock;
    beat('walk', Math.max(0.05, r.path.getLength() / PACE));
  }

  /* Check the outside of the driver's door, not the centre of the car.
     After stepping out, check the actual player on every cuff frame. */
  function inReach(r, subject) {
    var hand = officer.position.clone();
    var point = subject.clone();
    hand.y = floorUnder(hand) + 1.05;
    point.y = floorUnder(point) + 1.05;
    var home = houseOf(r), walls = r.walls;
    if (home) {
      if (RC.homes.upstairs()) return false;
      walls = wallsBetween(home, walls, officer.position, subject);
      if (!walls) return false;
    }
    if (hand.distanceTo(point) > ARM_REACH) return false;
    if (!officer.visible || officer.parent !== scene) return false;
    if (walls.some(function (wall) {
      if (!wall.solid) return false;
      var from = hand.clone().applyMatrix4(wall.inverse);
      return enters(wall, from, point.clone().applyMatrix4(wall.inverse).sub(from), 0) < 1;
    })) return false;
    return !RC.weapons.policeCover(hand, point, officer);
  }

  /* true while the live body moves the officer */
  function live() { return !!body && body.state.phase !== 'idle'; }

  /* The cars he can bump into or fall over. */
  function carsAround(r) {
    var cars = [r.mesh || RC.car.mesh];
    if (!r.walker) cars.push(r.cruiser);
    return cars;
  }

  function moveBody(r, dt) {
    body.update(dt, carsAround(r));
    var ground = RC.car.groundHeight(officer.position.x, officer.position.z);
    shadow.position.set(officer.position.x, ground + 0.025, officer.position.z);
  }

  function breakAway(r) {
    contest(false);
    if (r.hold) r.hold.release();
    r.escape = 0;
    rest();
    if (r.leftArm && r.rightArm) r.leftArm.rotation.z = r.rightArm.rotation.z = 0;
    r.choice = null;
    r.idle = 0;
    r.still = 0;
    r.kept.getaways = (r.kept.getaways || 0) + 1;
    /* Out of his hands: his own weight carries him on, or down. */
    r.loose = live();
    if (r.loose) body.release();
    r.back = officer.position.clone();
    rig.armL.rotation.z = rig.armR.rotation.z = 0;
    r.step = offset(officer.rotation.y, 0, 0.75);
    r.step.multiplyScalar(freeWay(r.walls, r.back, r.back.clone().add(r.step)));
    cruiserDoor.open(0);
    cuffs.visible = false;
    beat('release', 1, 'resist.1');
    caption.textContent = 'Free of the officer · Get away!';
  }

  function turnTo(yaw, dt) {
    var by = Math.atan2(Math.sin(yaw - officer.rotation.y), Math.cos(yaw - officer.rotation.y));
    officer.rotation.y += Math.max(-7 * dt, Math.min(7 * dt, by));
  }

  /* Stay outside while the driver resists. Replan from the officer's
     feet, never from the cruiser door, once the subject stops. */
  function recover(r, dt, t, threat) {
    var ps = RC.player.state, car = RC.car.state;
    var foot = ps.mode === 'foot', target = foot ? ps.pos : carAt(r);
    var pos = officer.position;
    /* the wind and the driver close the door again */
    if (r.kept.door > 0 && hasDoor(r) && !foot) {
      r.kept.door = Math.max(0, r.kept.door - dt * 1.6);
      placeDoor(r);
      driverDoor.open(r.kept.door);
    } else {
      r.kept.door = 0;
      driverDoor.open(0);
    }
    if (r.hold) {                /* still letting go */
      r.elapsed = 0;
      return;
    }
    if (target.distanceTo(pos) > GOT_AWAY) {
      r.kept = { order: 0, door: r.kept.door, side: r.kept.side, pull: 0, hold: 0, cuff: 0,
        getaways: r.kept.getaways };
    }
    if (r.loose) {
      moveBody(r, dt);
      if (t >= 1) panel.hidden = true;
      r.steady = body.state.phase === 'standing' && body.state.speed < 0.3 ? (r.steady || 0) + dt : 0;
      if (r.steady < 0.25) return;
      body.stop();
      r.loose = false;
      r.steady = 0;
      r.back.copy(pos);
      r.step.set(0, 0, 0);
      r.elapsed = r.duration;
      rest();
      return;
    }
    pos.copy(r.back).addScaledVector(r.step, ease(t));
    pos.y = RC.car.groundHeight(pos.x, pos.z);
    shadow.position.set(pos.x, pos.y + 0.025, pos.z);
    turnTo(face(pos, target), dt);
    rig.spine.rotation.x = 0.28 * Math.sin(t * Math.PI);
    rig.legL.rotation.x = -0.38 * Math.sin(t * Math.PI);
    rig.legR.rotation.x = -rig.legL.rotation.x;
    pistol.visible = threat && t > 0.45;
    var out = r.source && r.source.officerOut;
    pistol.userData.flash.visible = !!(out && out.flash > 0 && pistol.visible);
    if (out) out.flash = Math.max(0, out.flash - dt);
    rig.armL.rotation.x = rig.armR.rotation.x = pistol.visible ? 1.55 : 0.95 * (1 - t);
    rig.armL.rotation.z = pistol.visible ? 0.48 : 0;
    rig.armR.rotation.z = pistol.visible ? -0.21 : 0;
    if (t < 1) return;
    panel.hidden = true;
    if (threat || RC.player.down) return;
    /* Only after a getaway, walk back to the parked patrol car. */
    if (r.walker && target.distanceTo(pos) > 6.5) return clear();
    /* twice shaken off, he does not leave his car for a third try */
    var leash = r.kept.getaways > 1 ? 8 : 20;
    if (!r.walker && target.distanceTo(r.cruiser.position) > leash) {
      var door = r.cruiser.position.clone().add(offset(r.cruiser.rotation.y, r.out * 1.48, 0.19));
      r.path = approach(pos.clone(), door, r.walls, r.cruiser, car.pos, car.heading, 0.92, 2.24);
      if (r.path) {
        r.phase = 'return';
        r.duration = Math.max(0.4, r.path.getLength() / 3);
        r.elapsed = 0;
      }
      return;
    }
    var speed = foot ? ps.speed : car.speed;
    /* rolling a little counts as standing, and a tap does not start it over */
    r.still = Math.abs(speed) < 1.2 ? r.still + dt : Math.max(0, r.still - dt);
    if (r.still >= 0.65 && !r.cool) {
      r.still = 0;
      start(r.cruiser, r.source, r.release, true);
    }
  }

  function returnWalk(r, t) {
    var pos = officer.position;
    r.path.getPoint(t, pos);
    officer.rotation.y = face(pos, r.path.getPoint(Math.min(1, t + 0.05)));
    pos.y = RC.car.groundHeight(pos.x, pos.z);
    shadow.position.set(pos.x, pos.y + 0.025, pos.z);
    if (walk) walk.step(r.dt, pos.x, pos.y, pos.z, officer.rotation.y, function (x, z) {
          return floorUnder(new THREE.Vector3(x, 0, z));
        });
    else {
      var stride = Math.sin(r.elapsed * 13);
      rig.legL.rotation.x = rig.armR.rotation.x = stride * 0.4;
      rig.legR.rotation.x = rig.armL.rotation.x = -stride * 0.4;
    }
    if (t < 1) return;
    r.phase = 'board';
    r.elapsed = 0;
    r.duration = 1.35;
    cruiserDoor.place(r.cruiser, r.cruiser.position, r.cruiser.rotation.y, 0.94, r.out);
    sound('doorOpen');
  }

  function boardCruiser(r, t) {
    var h = r.cruiser.rotation.y, seated = ease((t - 0.25) / 0.55);
    cruiserDoor.open(ease(t * 4) * ease((1 - t) * 3));
    officer.position.copy(r.cruiser.position).add(offset(h, r.out * (1.48 - seated * 0.89), 0.19));
    officer.position.y -= seated * 0.32;
    officer.rotation.y = h + r.out * Math.PI / 2;
    officer.visible = shadow.visible = seated < 0.82;
    shadow.position.x = officer.position.x;
    shadow.position.z = officer.position.z;
    if (t >= 1) {
      sound('doorClose');
      clear();
    }
  }

  function advance(r) {
    switch (r.phase) {
      case 'exit':
        sound('doorClose');
        r.planned = -9;
        beat('walk', Math.max(0.05, r.path.getLength() / PACE), r.foot ? 'foot.2' : 'approach.2');
        break;
      case 'walk':
        if (r.covered) {
          var way = reach(officer.position.clone(), r.target, r.walls, r.cruiser);
          if (!way) return breakAway(r);
          r.path = way.path;
          r.end = way.end;
          r.covered = false;
          beat('walk', Math.max(0.05, r.path.getLength() / PACE), 'foot.2');
          return;
        }
        if (houseOf(r) && RC.homes.upstairs()) {
          beat('order', ORDER_TIME);     /* he calls up from the hall */
          break;
        }
        if (!inReach(r, r.contact)) {
          /* a step short, because the player moved: go on, but not for ever */
          r.missed = (r.missed || 0) + 1;
          return r.missed > 8 ? breakAway(r) : follow(r);
        }
        r.missed = 0;
        if (r.kept.order < ORDER_TIME || awaitsGun(r)) {
          beat('order', ORDER_TIME, r.foot ? 'foot.3' : 'orderOut.1');
          r.elapsed = r.kept.order;
        } else takeHold(r);
        break;
      case 'order':
        if (!awaitsGun(r)) takeHold(r);
        break;
      case 'grab':
        if (r.hold) { r.hold.stop(); r.hold = null; }
        if (!r.foot) {
          if (!RC.player.exit(r.side, r.access)) return;    /* still rolling: he holds on */
          if (body) body.stop();
          r.atDoor = false;
          r.foot = true;
          r.kept.hold = HOLD_TIME;
          r.kept.door = 0;
          driverDoor.open(0);
        }
        r.target.copy(RC.player.state.pos);
        r.contact.copy(r.target);
        /* from where the struggle has left him, not inside the player */
        r.end = officer.position.clone();
        var gap = r.end.clone().sub(r.target).setY(0);
        if (gap.length() < 0.1) gap.copy(offset(RC.player.state.heading, 0, 1));
        if (gap.length() < 0.7) r.end.copy(r.target).add(gap.setLength(0.7));
        if (!inReach(r, r.contact)) return follow(r);
        r.facing = RC.player.state.heading;
        r.away = face(officer.position, r.target);
        r.from = officer.position.clone();
        contest(false);
        rest();
        r.cuffHands = ease(r.hands);
        beat('cuffs', CUFF_TIME, 'pullOut.4');
        r.elapsed = r.kept.cuff;
        r.taken = 0;
        break;
      case 'cuffs':
        if (r.clicked) RC.app.setState('busted');
        break;
    }
  }

  /* How long he has done nothing, and how long of that as somebody who is
     giving up: the second is what brings the gun down. */
  function waitOut(r, done, speed, dt) {
    r.idle = done || speed >= 1.2 || r.clock - r.fought < FIGHTS ? 0 : r.idle + dt;
    /* a reload or a look at another window is no surrender */
    r.quiet = r.idle && r.choice === 'comply' && r.foot && document.hasFocus() &&
      !RC.weapons.ammoState().reloading ? (r.quiet || 0) + dt : 0;
  }

  function givingUp(r) { return r.quiet >= DROP_WAIT; }

  function pistolOut() {
    var w = RC.weapons.state;
    return w.equipped && !w.dropped && !RC.combatInput.unarmed && !RC.combatInput.heavy;
  }

  /* Nobody lays hands on an armed man who is not fighting: the order is
     to put the gun down, and he is given the time to do it. */
  function awaitsGun(r) {
    return r.foot && r.choice !== 'resist' &&
      (pistolOut() || RC.player.surrendering && !RC.player.handsUp);
  }

  function takeHold(r) {
    r.kept.order = ORDER_TIME;
    if (hasDoor(r) && !r.kept.door) sound('doorOpen');
    beat('grab', HOLD_TIME, r.choice === 'resist' ? null : r.foot ? 'foot.4' :
      r.kept.pull ? 'pullOut.3' : 'pullOut.1');
    r.elapsed = r.foot ? r.kept.hold : 0;
    r.near = 0;
  }

  /* The driver's arm at the open door, in the car's own frame. It comes out
     with him, and jerks back when he resists. */
  function placeGrip(r) {
    var car = RC.car.state;
    if (!grip) grip = new THREE.Object3D();
    var jerk = (r.clock - r.tugAt) / 0.45;
    r.tug = jerk < 1 ? Math.sin(Math.PI * jerk) : 0;
    var x = r.width + 0.02 + 0.16 * ease(r.kept.pull) - 0.07 * r.tug;
    grip.position.copy(car.pos).add(offset(car.heading, r.side * x, 0.24));
    grip.position.y += 1.06;
    grip.rotation.y = car.heading;
    grip.updateMatrixWorld(true);
  }

  /* Opens the door, takes hold, and pulls. He gets the driver out only while
     he stands and holds: nothing here runs by the clock. */
  function extract(r, dt, speed, fighting) {
    var kept = r.kept;
    if (hasDoor(r) && kept.door < r.most) {
      kept.door = Math.min(r.most, kept.door + dt / 0.55);
      driverDoor.open(ease(kept.door / r.most) * r.most);
      officerAt(r, r.end, r.contact, 0, ease(kept.door / r.most * 2), 0, 0, dt);
      return;
    }
    if (!live() && r.near < 1) {        /* a step into the open doorway */
      r.near = Math.min(1, r.near + dt / 0.4);
      var car = RC.car.state;
      var at = car.pos.clone().add(offset(car.heading, r.side * (r.width + 0.44), 0.42));
      officerAt(r, r.end.clone().lerp(at, ease(r.near)), r.contact, 0.6 * Math.sin(r.near * Math.PI), 1, 0, 0, dt);
      return;
    }
    placeGrip(r);
    var pull = 1;
    if (body) {
      if (!live() || !body.state.holding) {
        if (live()) return breakAway(r);
        if (!body.grab(grip, new THREE.Vector3())) {
          body.stop();
          return follow(r);
        }
      }
      moveBody(r, dt);
      if (!body.state.holding) return breakAway(r);
      if (!r.hold) { r.atDoor = true; takeInArms(r); }
      contest(true);
      if (r.escape >= 0.97) return slipFree(r);
    } else {
      officerAt(r, r.end, r.contact, 0, 1, 0, 0, dt);
      if (!inReach(r, r.contact)) return breakAway(r);
    }
    pull *= Math.max(0, Math.min(1, 1.5 - speed));
    kept.pull = Math.min(1, kept.pull + pull * dt /
      (fighting ? PULL_HARD : r.choice === 'comply' ? PULL_EASY : PULL_TIME));
    RC.player.posePulled(kept.pull, r.side, r.tug, r.bike);
    if (kept.pull >= 1) advance(r);
  }

  /* The officer on his own legs: walking, reaching out, cuffing. */
  function officerAt(r, at, look, stride, extend, fasten, t, dt) {
    var pos = officer.position;
    pos.copy(at);
    turnTo(face(pos, look), dt);
    var ground = floorUnder(pos);
    pos.y = ground - 0.065 * stride * stride;
    shadow.position.set(pos.x, ground + 0.025, pos.z);
    if (stride) shadow.position.add(offset(officer.rotation.y, 0, Math.abs(stride) * 0.32));
    if (walk) walk.rest();
    rig.legL.rotation.x = stride * 0.43;
    rig.legR.rotation.x = -stride * 0.43;
    rig.spine.rotation.x = -0.18 * extend;
    rig.armL.rotation.z = 0.24 * fasten;
    rig.armR.rotation.z = -0.24 * fasten;
    rig.armL.rotation.x = -stride * 0.31 + extend * 0.85 - fasten * 0.24;
    rig.armR.rotation.x = stride * 0.31 + extend * 0.99 - fasten * 0.34 + 0.2 * Math.sin(t * Math.PI * 2) * fasten;
  }

  function cuffPose(r, t, taken) {
    var turn = Math.atan2(Math.sin(r.away - r.facing), Math.cos(r.away - r.facing));
    var pose = ease(taken);
    RC.player.poseArrest(r.target, r.facing + turn * pose, 0, -0.55 * pose, 0);
    if (r.leftArm && r.rightArm) {
      r.leftArm.rotation.z = 0.32 * pose;
      r.rightArm.rotation.z = -0.32 * pose;
    }
    var ground = RC.car.groundHeight(r.target.x, r.target.z);
    var mid = r.target.clone().lerp(officer.position, 0.43);
    mid.y = ground + 0.92;
    var cam = RC.camera.camera;
    var distance = Math.max(2.05, 1.65 / cam.aspect);
    if (!r.view) r.view = chooseView(r.walls, [mid], r.heading, r.cameraSide, distance, r.nearCar);
    var view = offset(r.heading, r.view[0] * distance, r.view[1] * distance);
    cam.position.copy(mid).addScaledVector(view, freeWay(r.walls, mid, mid.clone().add(view)));
    cam.position.y += 0.38;
    cam.lookAt(mid);
    cuffs.visible = t >= 0.36;
    if (cuffs.visible) {
      var close = ease((t - 0.36) / 0.36);
      cuffs.rotation.set(1.25 * close, r.away, (1 - close) * 0.55, 'YXZ');
      cuffs.position.copy(r.target).add(offset(r.away, 0, 0.26 + 0.17 * (1 - close)));
      cuffs.position.y = ground + 0.91 + 0.13 * (1 - close);
      if (close === 1 && !r.clicked) {
        sound('cuffs');
        r.clicked = true;
      }
    }
  }

  function update(dt) {
    if (!run) return;
    advanceRun(dt);
    pose(dt);
  }

  function advanceRun(dt) {
    var r = run;
    var ps = RC.player.state, input = RC.core.input;
    var control = input.state();
    if (!RC.police.state.wanted || !r.cruiser.parent || (!r.walker && !r.cruiser.visible) ||
        (r.source && (r.source.dead || r.source.officerDown))) return clear();
    r.elapsed += dt;
    r.clock += dt;
    r.dt = dt;
    r.cool = Math.max(0, r.cool - dt);
    r.escape = Math.max(0, r.escape - EASE * dt);
    var t = Math.min(1, r.elapsed / r.duration);
    /* a weapon in his hand again, and they back off */
    if (RC.police.wary && !r.hold && r.phase !== 'cuffs' && RC.police.armed()) RC.police.threaten();
    var threat = RC.police.threatActive();
    if (r.phase === 'release') return recover(r, dt, t, threat);
    if (r.phase === 'board') return boardCruiser(r, t);
    if (r.phase === 'return') {
      if (threat) return breakAway(r);
      return returnWalk(r, t);
    }
    var danger = threat || RC.player.down;
    var done = action(r, control, input);
    if (done) {
      fight(r);
      if (done === 'aim') RC.police.threaten();
      /* legs and pedals help a little against a hold */
      if (done === 'move' && RC.struggleControls && RC.struggleControls.active) {
        r.escape = Math.min(1, r.escape + 0.2 * dt);
      }
    }
    var fighting = r.clock - r.fought < FIGHTS;
    var speed = Math.abs(ps.speed);
    r.fled = speed > (r.foot ? RUN_OFF : DRIVE_OFF) ? r.fled + dt : 0;
    /* stopped and left alone long enough, he is giving up */
    waitOut(r, done, speed, dt);
    if (r.idle >= IDLE && r.choice !== 'comply') {
      r.choice = 'comply';
      r.escape = 0;
      caption.textContent = 'Stay still to surrender';
    }
    /* getting out quietly is no flight: the officer comes round to him */
    if (!r.foot && ps.mode === 'foot' && !danger && r.phase !== 'grab') {
      r.foot = true;
      r.access = null;
      r.lying = false;
      r.kept.door = 0;
      driverDoor.open(0);
      r.contact.copy(ps.pos);
      if (r.phase !== 'exit') return follow(r);
      var round = plan(r, r.start);
      if (!round) return breakAway(r);
      Object.assign(r, round);
    }

    var actual = r.foot ? ps.pos : carAt(r);
    if (r.foot) r.contact.copy(actual);
    else {
      if (r.access) r.contact.copy(r.access.stand);
      else r.contact.copy(actual).add(offset(RC.car.state.heading, r.side * (r.width + 0.12), 0.2));
      placeDoor(r);
    }
    if (r.phase === 'exit') return stepOut(r, dt, t, danger);
    if (!officer.visible || officer.parent !== scene) return clear();
    /* What ends an attempt: danger, or the player really leaving. While the
       officer holds on, only his own hands and legs decide. */
    if (danger || r.foot !== (ps.mode === 'foot')) return breakAway(r);
    if (!live() && (r.fled > 0.35 || officer.position.distanceTo(actual) > 12)) return breakAway(r);

    var moved = actual.distanceTo(r.target);
    var pos = officer.position;
    switch (r.phase) {
      case 'walk':
        if (houseOf(r) && r.porch && pos.distanceTo(r.porch) < 1.3) {
          var door = RC.homes.action(r.porch);
          if (door && door.text === 'Open') door.run();
        }
        if (moved > 0.25 && r.clock - r.planned > 0.3) {
          follow(r);
          if (r.phase !== 'walk') return;
          t = 0;
        }
        r.steps += dt * 11.9;
        var stride = Math.sin(r.steps) * Math.min(1, (1 - t) * r.duration * 5);
        var at = r.path.getPoint(t), ahead = t < 0.96 ? r.path.getPoint(t + 0.04) : r.contact;
        officerAt(r, at, ahead, walk ? 0 : stride, 0, 0, 0, dt);
        if (walk) walk.step(dt, at.x, officer.position.y, at.z, officer.rotation.y, function (x, z) {
          return floorUnder(new THREE.Vector3(x, 0, z));
        });
        /* walking along with somebody on foot he takes hold all the same */
        if (r.foot && r.kept.order >= ORDER_TIME && !awaitsGun(r) && inReach(r, r.contact)) {
          r.kept.hold += dt;
          if (r.kept.hold >= HOLD_TIME) { r.phase = 'grab'; return advance(r); }
        }
        break;
      case 'order':
        if (fighting) r.elapsed += dt;    /* no use asking any longer */
        r.kept.order = Math.min(ORDER_TIME, r.elapsed);
        officerAt(r, r.end, r.contact, 0, 0, 0, 0, dt);
        if (moved > 0.3 || !inReach(r, r.contact)) return follow(r);
        break;
      case 'grab':
        if (!r.foot) {
          if (!live() && (moved > 0.3 || !inReach(r, r.contact))) return follow(r);
          if (r.access) {
            var actor = RC.player.body;
            RC.vehicleEntry.pose(r.access, 1 - t, actor.figure, actor.rig);
            if (t === 1) advance(r);
            return;
          }
          return extract(r, dt, speed, fighting);
        }
        if (r.hold || (RC.grapple && r.choice !== 'comply' && r.kept.hold < GRIP)) {
          return holdOnFoot(r, dt);
        }
        if (fighting) r.elapsed -= dt * 0.6;
        r.kept.hold = r.elapsed;
        officerAt(r, r.end, r.contact, 0, ease(t * 2), 0, 0, dt);
        if (moved > 0.35 || !inReach(r, r.contact)) return follow(r);
        break;
      case 'cuffs':
        /* until the cuffs are on he can still wrench himself free */
        contest(!r.clicked);
        if (!r.clicked) {
          if (r.escape >= 0.97) return slipFree(r);
          if (fighting) r.elapsed -= dt * 0.6;
          r.kept.cuff = r.elapsed;
        }
        t = Math.min(1, r.elapsed / r.duration);
        r.taken = Math.min(1, r.taken + dt * 3);
        pos = r.from.clone().lerp(r.end.clone().lerp(r.target, 0.14), ease(r.taken));
        officerAt(r, pos, r.contact, 0, 1, ease(r.taken), t, dt);
        if (!r.clicked && !inReach(r, r.contact)) return breakAway(r);
        if (r.clicked) contest(false);
        cuffPose(r, t, r.taken);
        break;
    }
    if (r.elapsed >= r.duration) advance(r);
  }

  /* He lunges; a step aside beats it. Once he has hold, the player stays
     where he is until the officer is ready for the cuffs, or wins free. */
  function holdOnFoot(r, dt) {
    var ps = RC.player.state;
    r.elapsed = 0;
    if (!r.hold) {
      if (r.cool || !inReach(r, r.contact)) return follow(r);
      turnTo(face(officer.position, r.contact), 1);
      takeInArms(r);
      if (!r.hold) r.kept.hold = GRIP;
      return;
    }
    var st = r.hold.state;
    if (st.holding) {
      if (!r.held) r.held = ps.pos.clone();
      ps.pos.copy(r.held);
      ps.speed = 0;
      r.target.copy(r.held);
      contest(true);
      if (r.escape >= 0.97) return slipFree(r);
      r.kept.hold += dt * (r.choice === 'comply' ? 2 : 1 - 0.5 * st.slip);
      if (r.kept.hold >= GRIP) {
        r.hands = 0;
        advance(r);
      }
    } else if (st.phase === 'release' || st.phase === 'stagger') {
      /* missed, or torn from his hands */
      r.cool = 1.5;
      breakAway(r);
    }
  }

  /* Out of the cruiser. A shot before he clears the door must not strand
     him inside. */
  function stepOut(r, dt, t, danger) {
    if (danger) r.alarm = true;
    var out = ease((t - 0.2) / 0.55);
    cruiserDoor.open(ease(t * 3) * ease((1 - t) * 4));
    var at = r.start.clone().add(offset(r.cruiser.rotation.y, -r.out * (1 - out) * 0.89, 0));
    officer.rotation.y = face(at, r.path.getPoint(0.04));
    officerAt(r, at, r.path.getPoint(0.04), 0, 0, 0, 0, dt);
    officer.position.y -= (1 - out) * 0.32;
    officer.visible = shadow.visible = out > 0.18;
    if (t < 1) return;
    if (r.alarm) return breakAway(r);
    advance(r);
  }

  function clear(fallen) {
    if (!run) return;
    if (run.access) run.access.door.swing(0);
    window.removeEventListener('resize', placePanel);
    contest(false);
    if (run.hold) run.hold.stop();
    if (run.handsShown) handsUp(0);
    panel.hidden = true;
    if (body) body.stop();
    delete officer.userData.weaponTarget;
    if (run.source) delete run.source.officerOut;
    if (fallen !== true) {
      officer.visible = false;
      if (RC.npcWounds) RC.npcWounds.heal(officer);
    }
    pistol.visible = shadow.visible = cuffs.visible = false;
    if (run.leftArm && run.rightArm) run.leftArm.rotation.z = run.rightArm.rotation.z = 0;
    driverDoor.open(0);
    cruiserDoor.open(0);
    run.cruiser.remove(bumper);
    RC.core.renderer.localClippingEnabled = run.clipping;
    if (run.release) run.release(officer.position, officer.rotation.y);
    run = null;
  }

  /* The player takes the cruiser of this arrest: it ends, and the answer is
     where its officer stands, or null while he is still inside. */
  /* Where the officer of this arrest stands, if he is that car's and is out. */
  function officerOf(source) {
    return run && run.source === source && officer.visible ? officer.position : null;
  }

  function leave(source) {
    if (!run || run.source !== source) return null;
    var at = officer.visible ? officer.position.clone() : null;
    clear();
    return at;
  }

  return { warmUp: warmUp, start: start, unpose: unpose, update: update, clear: clear, leave: leave,
    officerOf: officerOf,
    waitOut: waitOut, givingUp: givingUp, planIndoors: planIndoors, wallsBetween: wallsBetween,
    /* In his hands, giving up or being cuffed, on foot: the gun is out of
       use. weapons.js and player.js both go by this. */
    get disarmed() {
      return !!run && run.foot && run.phase !== 'return' && run.phase !== 'board' &&
        (!!run.hold || run.phase === 'cuffs');
    },
    /* The officer has him: no door of his own to open. */
    get holding() {
      return !!run && (!!run.hold || run.phase === 'grab' || run.phase === 'cuffs');
    },
    get surrendering() {
      return !!run && run.foot && !run.hold && givingUp(run) &&
        /^(walk|order|grab)$/.test(run.phase);
    },
    get source() { return run ? run.source : null; },
    /* the officer of this arrest while he is to be seen, for friends in a
       LAN game (lan/population.js, combat.js) */
    get figure() {
      return run && officer && officer.visible && officer.parent ?
        { root: officer, rig: rig, gun: pistol.visible } : null;
    },
    /* the cuffs while they are out, and whether the player's pose is the
       arrest's: the friends see both (lan/arrest-view.js) */
    get cuffs() { return run && cuffs.visible ? cuffs : null; },
    get posing() {
      return !!run && run.foot && (run.hands > 0 || !!run.hold || run.phase === 'cuffs' ||
        RC.player.surrendering);
    },
    get approachingOfficer() { return run && run.foot && run.phase === 'walk' ? officer : null; },
    setPaused: function (paused) {
      panel.hidden = paused || !!(RC.struggleControls && RC.struggleControls.active) ||
        run.phase === 'return' || run.phase === 'board' ||
        (run.phase === 'release' && run.elapsed >= 1);
    },
    get active() { return !!run; } };
})();
