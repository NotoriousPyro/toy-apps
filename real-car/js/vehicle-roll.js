/* Real Car — wheel lift and rollover of the vehicles he drives.
 *
 * The springs' lean is js/body-attitude.js. This is what happens beyond
 * it: the sideways pull unloads the inside wheels and, when its moment
 * about the outer tyres beats the weight's, the whole vehicle turns about
 * that edge, onto its side, and with enough swing on over the edge of the
 * roof. It depends on the vehicle's own width and height only: a low
 * saloon slides before it tips, a tall van does not. A kerb struck
 * sideways or a hit below the centre of mass can trip either.
 *
 * Each vehicle keeps its own attitude, also after he leaves it: nothing
 * but gravity, a blow or recover() ever turns it back.
 *
 * reset(dims, mesh) the vehicle now driven; dims null: it cannot tip.
 * topple(mesh, side) a blow takes one that stands over (side +1: right).
 * step(dt, input) each frame, input.ay = the tyres' sideways acceleration
 * (m/s², + = right), input.g = the load on both axles per kg,
 * input.latVel and input.hit its sideways speed and contact change (m/s),
 * input.lean the sprung body roll (rad), input.rise the kerb height met
 * by the leading wheels (m). pose(mesh, pos, heading) places the mesh.
 * update(dt) settles the ones left behind. lie(mesh) is what a tipped one
 * covers. recover() turns the driven one
 * back; base(mesh) is where a tipped one stands {x, z, h};
 * move(from, to) hands the attitude to another mesh; clear() for a new
 * round. state.angle: rad about the edge, 0..π; state.side: +1 right,
 * -1 left; state.unload: 0..1 load off the inside wheels. */
window.RC = window.RC || {};
RC.vehicleRoll = (function () {
  'use strict';

  var G = 9.81, FLAT = Math.PI / 2;
  var bodies = [], cur = null;
  var state = { mid: 0, offX: 0, offY: 0, angle: 0, side: 1, unload: 0, landed: 0, latKept: 1, rate: 0 };

  function find(mesh) {
    for (var i = 0; i < bodies.length; i++) if (bodies[i].mesh === mesh) return bodies[i];
    return null;
  }

  /* What shows of a car's belly: the floor pan, both axles and the
     exhaust. Added the first time it lies over, shared by all. */
  var bellyParts = null;
  function belly(b) {
    var group = b.mesh.getObjectByName('underside');
    if (group) return group;
    if (!bellyParts) {
      var box = new THREE.BoxGeometry(1, 1, 1);
      var dark = new THREE.MeshLambertMaterial({ color: 0x17181a });
      var steel = new THREE.MeshLambertMaterial({ color: 0x6d6a64 });
      bellyParts = { box: box, dark: dark, steel: steel };
    }
    group = new THREE.Group();
    group.name = 'underside';
    var w = (b.half - 0.1) * 2;
    function part(material, sx, sy, sz, x, y, z) {
      var m = new THREE.Mesh(bellyParts.box, material);
      m.scale.set(sx, sy, sz);
      m.position.set(x, y, z);
      m.raycast = function () {};
      group.add(m);
    }
    part(bellyParts.dark, w * 0.66, 0.08, 2.2, 0, 0.23, 0);
    [-1, 1].forEach(function (end) {
      part(bellyParts.steel, w * 0.82, 0.07, 0.09, 0, 0.2, end * 1.38);
    });
    part(bellyParts.steel, 0.1, 0.07, 2.9, w * 0.17, 0.17, 0.35);   /* exhaust */
    part(bellyParts.steel, 0.42, 0.12, 0.55, w * 0.17, 0.17, 1.0);  /* silencer */
    part(bellyParts.dark, w * 0.36, 0.14, 0.7, -w * 0.06, 0.2, -1.0); /* sump */
    b.mesh.add(group);
    return group;
  }

  function setDown(b) {
    var mesh = b.mesh;
    if (!b.posed || !mesh) return;
    b.posed = false;
    mesh.rotation.z = 0;
    mesh.position.set(b.x, b.y, b.z);
    var under = mesh.getObjectByName('underside');
    if (under) under.visible = false;
    b.last = null;
    var shadow = mesh.getObjectByName('contact-shadow');
    if (shadow && shadow.userData.base) {
      shadow.position.copy(shadow.userData.base);
      if (shadow.userData.flat) shadow.quaternion.copy(shadow.userData.flat);
    }
  }

  function show() {
    var b = cur;
    state.angle = b ? b.angle : 0;
    state.side = b ? b.side : 1;
    state.rate = b ? b.rate : 0;
    state.offX = b ? b.offX : 0;
    state.offY = b ? b.offY : 0;
    /* the middle of the body, for the camera */
    state.mid = b ? b.offX + b.side * b.tall / 2 * Math.sin(b.angle) : 0;
    if (!b) state.unload = state.landed = 0;
  }

  function reset(dims, mesh) {
    cur = null;
    if (dims && mesh) {
      cur = find(mesh);
      if (!cur) {
        cur = { mesh: mesh, angle: 0, side: 1, rate: 0, pull: 0, righting: false,
          posed: false, last: null, x: 0, y: 0, z: 0, h: 0, offX: 0, offY: 0,
          tall: dims.height, half: dims.halfTrack + 0.1,   /* the tyre's outer edge */
          /* centre of mass: tall bodies carry their load higher */
          height: dims.height * (dims.height > 2 ? 0.47 : 0.38) };
        bodies.push(cur);
      }
      cur.pull = 0;
    }
    state.unload = state.landed = 0;
    state.latKept = 1;
    show();
  }

  /* A blow from outside that takes a standing vehicle over, to side (+1
     its right). False when it cannot go, or already lies over. */
  function topple(mesh, side) {
    var size = mesh.userData.size, b = find(mesh);
    if (!size || !size.height || size.height > 3.4 || b && (b === cur || b.angle > 0.02)) return false;
    if (!b) {
      b = { mesh: mesh, pull: 0, righting: false, posed: false, last: null, offX: 0, offY: 0,
        tall: size.height, half: size.x / 2,
        height: size.height * (size.height > 2 ? 0.47 : 0.38) };
      bodies.push(b);
    }
    b.x = mesh.position.x; b.y = mesh.position.y; b.z = mesh.position.z; b.h = mesh.rotation.y;
    b.side = side;
    b.angle = 0.03;
    b.rate = 4.2;
    place(b, null);
    return true;
  }

  function clear() {
    bodies.forEach(setDown);
    bodies = [];
    cur = null;
    show();
  }

  /* back on its wheels and no longer kept: the car is put back elsewhere */
  function forget(mesh) {
    var b = find(mesh);
    if (!b) return;
    setDown(b);
    bodies.splice(bodies.indexOf(b), 1);
    if (cur === b) cur = null;
  }

  function move(from, to) {
    var b = find(from), old = find(to);
    if (old) { setDown(old); bodies.splice(bodies.indexOf(old), 1); }
    if (!b) return;
    setDown(b);
    b.mesh = to;
    if (cur === b) cur = null;
    if (b.angle) place(b, null);
    show();
  }

  function base(mesh) {
    var b = find(mesh);
    return b && b.posed ? { x: b.x, z: b.z, h: b.h, side: b.side } : null;
  }

  /* How a vehicle that lies on its side or roof covers the road: off, the
     middle of what shows, in metres to the right of where it stands, and
     half its width there. Null while it is still on its wheels. */
  function lie(mesh) {
    var b = find(mesh);
    if (!b || b.angle <= 0.8) return null;
    var sin = Math.sin(b.angle), shift = b.side * b.tall / 2 * sin;
    return { off: b.offX + shift, shift: shift,
      half: (b.half - 0.1) * Math.abs(Math.cos(b.angle)) + b.tall / 2 * sin };
  }

  /* true while it is still turning over, or being set back up */
  function moving(mesh) {
    var b = find(mesh);
    return !!b && (b.righting || Math.abs(b.rate) > 0.05);
  }

  function recover() {
    if (cur && cur.angle > 0.8) { cur.righting = true; cur.rate = 0; }
  }

  /* per kg, about the edge it turns on */
  function inertia(b, over) {
    var h = over ? b.tall - b.height : b.height;
    return (b.half * b.half + h * h) * 1.3;
  }

  /* an angular blow towards one side; against a lift on the other it
     only brakes that */
  function kick(b, side, amount) {
    if (side !== b.side) {
      if (b.angle > 0.02) { b.rate -= amount; return; }
      b.side = side;
      b.rate = 0;
    }
    b.rate += amount;
  }

  /* gravity, the tyres' pull and the ground, for one body */
  function turnOver(b, dt, pull, lean, g) {
    var landed = 0;
    if (b.righting) {
      b.angle = Math.max(0, b.angle - dt * 1.8);
      b.rate = 0;
      if (!b.angle) b.righting = false;
      return 0;
    }
    /* the sprung body leans out and takes the weight with it */
    var arm = b.half - b.height * Math.min(0.1, Math.abs(lean));
    var n = Math.ceil(dt * 120), h = dt / n;
    for (var i = 0; i < n; i++) {
      var a = b.angle, cos = Math.cos(a), sin = Math.sin(a);
      if (a === FLAT && !b.rate) break;          /* at rest on its side */
      if (a === Math.PI && !b.rate) break;       /* or on its roof */
      var over = a > FLAT || (a === FLAT && b.rate > 0);
      var turn;
      if (over) {                                /* on the edge of the roof */
        turn = g * (-b.half * cos + (b.height - b.tall) * sin) / inertia(b, true);
      } else {
        /* lying over, the tyres no longer pull it */
        var out = a < 0.8 ? -b.side * pull : 0;
        turn = (out * (b.height * cos + arm * sin) - g * (arm * cos - b.height * sin)) / inertia(b);
      }
      if (a <= 0 && b.rate <= 0 && turn <= 0) { b.rate = 0; b.angle = 0; break; }
      b.rate += (turn - b.rate * 0.4) * h;
      var next = a + b.rate * h;
      if (next <= 0) {                           /* the lifted wheels come down */
        landed = Math.max(landed, -b.rate);
        next = 0;
        b.rate = b.rate < -0.8 ? -b.rate * 0.2 : 0;
      } else if ((a < FLAT && next >= FLAT) || (a > FLAT && next <= FLAT)) {
        /* the side strikes the road and takes some of the swing */
        landed = Math.max(landed, Math.abs(b.rate));
        next = FLAT;
        b.rate = Math.abs(b.rate) > 1.6 ? b.rate * 0.7 : 0;
      } else if (next >= Math.PI) {
        landed = Math.max(landed, b.rate);
        next = Math.PI;
        b.rate = b.rate > 1.5 ? -b.rate * 0.15 : 0;
      }
      b.angle = next;
    }
    return landed;
  }

  function step(dt, o) {
    var b = cur;
    state.landed = 0;
    state.latKept = 1;
    if (!(dt > 0) || !b) return state;
    var g = Math.max(0.8 * G, Math.min(1.2 * G, o.g || G));
    /* the load moves through the springs and tyres, not at once */
    b.pull += (o.ay - b.pull) * (1 - Math.exp(-dt / 0.12));

    if (o.rise > 0.07 && Math.abs(o.latVel) > 3) {
      /* a low kerb is mostly ridden over; one of 20 cm stops the wheel */
      kick(b, o.latVel > 0 ? 1 : -1, Math.min(1, o.rise / 0.2) *
        Math.abs(o.latVel) * 0.8 * Math.max(0, b.height - o.rise) / inertia(b));
      state.latKept = 0.4;
    }
    var above = b.height - 0.55;        /* bumpers strike at 0.55 m */
    if (above > 0.05 && Math.abs(o.hit) > 1) {
      kick(b, o.hit > 0 ? -1 : 1, Math.abs(o.hit) * above / inertia(b));
    }

    var arm = b.half - b.height * Math.min(0.1, Math.abs(o.lean));
    if (b.angle < 0.02 && b.rate <= 0 && Math.abs(b.pull) * b.height > g * arm) {
      b.side = b.pull > 0 ? -1 : 1;  /* a right turn loads the left */
    }
    state.unload = Math.min(1, Math.abs(b.pull) * b.height / (g * arm));
    state.landed = turnOver(b, dt, b.pull, o.lean, g);
    show();
    return state;
  }

  /* Turn the whole mesh about what touches the road; the shadow stays
     down. ground: the shadow's height where the caller sets it each frame
     and keeps it flat itself (his own car). */
  function place(b, ground) {
    var mesh = b.mesh, a = b.angle, side = b.side, half = b.half, tall = b.tall;
    if (!a && !b.posed) { b.offX = b.offY = 0; return; }
    var cos = Math.cos(a), sin = Math.sin(a), z = -side * a;
    /* how far the mesh's origin has moved, to its right and up */
    var x = a <= FLAT ? side * half * (1 - cos) : side * (half + tall - half * cos - tall * sin);
    var y = a <= FLAT ? half * sin : half * sin - tall * cos;
    mesh.rotation.order = 'YXZ';
    mesh.rotation.set(0, b.h, z);
    mesh.position.set(b.x + Math.cos(b.h) * x, b.y + y, b.z - Math.sin(b.h) * x);
    b.last = mesh.position.clone();
    b.posed = a > 0;
    b.offX = x;
    b.offY = y;
    if (a > 0.6 || mesh.getObjectByName('underside')) belly(b).visible = a > 0.6;
    var shadow = mesh.getObjectByName('contact-shadow');
    if (!shadow) return;
    var data = shadow.userData;
    if (!data.base) data.base = shadow.position.clone();
    /* it moves out under the body as that lies down */
    var dx = data.base.x + side * sin * tall / 2, dy = (ground == null ? data.base.y : ground) - y;
    var c = Math.cos(z), s = Math.sin(z);
    shadow.position.x = c * dx + s * dy;
    shadow.position.y = c * dy - s * dx;
    if (ground == null) {
      if (!data.flat) data.flat = shadow.quaternion.clone();
      shadow.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -z).multiply(data.flat);
    }
  }

  function pose(mesh, pos, heading, ground) {
    var b = find(mesh);
    if (!b) return;
    b.x = pos.x; b.y = pos.y || 0; b.z = pos.z; b.h = heading;
    place(b, ground);
    if (b === cur) show();
  }

  /* The ones he has left go on falling, and follow whoever shoves them. */
  function update(dt) {
    if (!(dt > 0)) return;
    bodies.forEach(function (b) {
      if (b === cur || !b.mesh.parent || (!b.angle && !b.posed)) return;
      if (b.last && b.mesh.position.distanceToSquared(b.last) > 1e-6) {
        b.x += b.mesh.position.x - b.last.x;
        b.z += b.mesh.position.z - b.last.z;
        b.h = b.mesh.rotation.y;
      }
      turnOver(b, Math.min(dt, 0.05), 0, 0, G);
      place(b, null);
    });
  }

  return { reset: reset, step: step, pose: pose, update: update, recover: recover,
    moving: moving, topple: topple, base: base, lie: lie, move: move, forget: forget, clear: clear, state: state };
})();
