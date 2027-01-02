/* Real Car — the workshop's view: the car, or the part being worked on
 * (js/workshop-focus.js), in the middle of what the panels leave open. The
 * camera glides round the car from one to the next, stays inside the walls,
 * and a drag or the wheel looks further until the next choice. It takes the
 * camera over from js/camera.js while the workshop is open, and hands it back
 * as it was. */
window.RC = window.RC || {};
RC.workshopCamera = (function () {
  'use strict';

  var REACH = 12;          /* m: a car further from the bay is left alone */
  var saved = null;
  var handoff = null;      /* what update() showed of the driven car, for release() */
  var now = null;                          /* where the camera is on its way */
  var look = { az: 0, el: 0, zoom: 1 };    /* what his drag and wheel add */
  var fingers = {}, listening = false, button = null;

  /* the driving view release() puts the car back into */
  function inCockpit() {
    return !!(RC.camera && typeof RC.camera.getMode === 'function' &&
      RC.camera.getMode() === 'cockpit');
  }

  function fitted(mesh) {
    return !!(mesh && RC.models && (RC.models.firetruckCabin && RC.models.firetruckCabin.of(mesh) ||
      RC.models.fleetCabins && RC.models.fleetCabins.of(mesh)));
  }

  function px(id, side) {
    var node = document.getElementById(id);
    if (!node || !node.getBoundingClientRect || !node.getClientRects().length) return 0;
    var r = node.getBoundingClientRect();
    return side === 'left' ? r.right : side === 'right' ? window.innerWidth - r.left :
      side === 'top' ? r.bottom : window.innerHeight - r.top;
  }

  function release() {
    now = null;
    look.az = look.el = 0;
    look.zoom = 1;
    fingers = {};
    if (button) button.hidden = true;
    if (saved) {
      var c = saved.camera;
      c.position.copy(saved.position);
      c.quaternion.copy(saved.quaternion);
      c.fov = saved.fov;
      if (c.clearViewOffset) c.clearViewOffset();
      c.updateProjectionMatrix();
      saved = null;
    }
    if (handoff) {
      /* back to exactly the chosen driving view, whose mode this never
         touches: cockpit hides an unfitted bodywork again, chase shows it,
         and a fitted taken car keeps its own mesh as player.js enforces */
      var cockpit = inCockpit();
      if (handoff.own) {
        if (RC.car && typeof RC.car.setCockpitView === 'function') {
          RC.car.setCockpitView(cockpit);
        }
      } else if (fitted(handoff.mesh)) {
        handoff.mesh.visible = true;
        if (handoff.car) handoff.car.visible = false;
      } else {
        handoff.mesh.visible = !cockpit;
        if (handoff.car) handoff.car.visible = cockpit;
      }
      handoff = null;
    }
  }

  /* The workshop looks at the car from outside, but the driving views hide
     parts of it: cockpit view hides the bodywork (RC.car.setCockpitView)
     and a taken car hides its own mesh for his (player.js enforces that
     every frame). While the workshop is open the driven vehicle is shown
     whole - body, wheels, glass, plate, upgrades and existing damage all
     hang off these nodes - and no unrelated car stands in for it. Called
     every frame, so a mode switch mid-session cannot hide it again. */
  function showWhole(mesh) {
    var car = RC.car || null, own = car && car.mesh;
    var isOwn = !!(own && mesh === own);
    if (!handoff || handoff.mesh !== mesh || handoff.own !== isOwn) {
      handoff = { mesh: mesh, own: isOwn, car: own };
    }
    if (isOwn) {
      if (typeof car.setCockpitView === 'function') car.setCockpitView(false);
    } else {
      mesh.visible = true;
      if (own) own.visible = false;
    }
  }

  /* the workshop's floor round the middle of the building, which faces west,
     short of the tyre rack and the bench along its walls */
  var ROOM = { x0: -4.5, x1: 4.35, z0: -4.75, z1: 9.5, low: 0.25, high: 4.3 };
  var EASE = 4.5;          /* of the way still to go, per second */
  var RAD = Math.PI / 180;

  /* how far from `from` one can go towards `d` and stay in the room */
  function room(from, d, b) {
    var far = 100;
    [[d.x, from.x - b.x, ROOM.x0, ROOM.x1], [d.z, from.z - b.z, ROOM.z0, ROOM.z1],
      [d.y, from.y - (b.y || 0), ROOM.low, ROOM.high]].forEach(function (a) {
      if (a[0] > 1e-6) far = Math.min(far, (a[3] - a[1]) / a[0]);
      else if (a[0] < -1e-6) far = Math.min(far, (a[2] - a[1]) / a[0]);
    });
    return Math.max(0, far);
  }

  /* car metres [forward, side, up] of a direction seen from the car */
  function direction(az, el) {
    var a = az * RAD, e = el * RAD;
    return [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)];
  }

  /* how far off a box has to be for all of it to fit the open window */
  function distance(f, mid, tanH, tanV) {
    var back = direction(f.az, f.el), a = f.az * RAD;
    var right = [-Math.sin(a), Math.cos(a), 0];
    var up = [back[1] * right[2] - back[2] * right[1], back[2] * right[0] - back[0] * right[2],
      back[0] * right[1] - back[1] * right[0]];
    function dot(p, q) { return p[0] * q[0] + p[1] * q[1] + p[2] * q[2]; }
    var far = 0;
    for (var i = 0; i < 8; i++) {
      var c = [0, 1, 2].map(function (k) { return (i >> k & 1 ? f.max[k] : f.min[k]) - mid[k]; });
      far = Math.max(far, dot(c, back) + Math.max(Math.abs(dot(c, right)) / tanH,
        Math.abs(dot(c, up)) / tanV));
    }
    return far * 1.06;
  }

  function clamp(v, low, high) { return Math.max(low, Math.min(high, v)); }

  /* ---- looking further by hand ---- */
  function turn(dx, dy) {
    look.az = clamp(look.az + dx * 0.35, -150, 150);
    look.el = clamp(look.el + dy * 0.25, -20, 55);
    shown();
  }
  function zoom(factor) {
    look.zoom = clamp(look.zoom * factor, 0.55, 1.8);
    shown();
  }
  function refocus() {
    look.az = look.el = 0;
    look.zoom = 1;
    if (button) button.hidden = true;
  }
  function shown() {
    if (button) button.hidden = false;
  }

  function span() {
    var ids = Object.keys(fingers);
    return ids.length < 2 ? 0 : Math.hypot(fingers[ids[0]].x - fingers[ids[1]].x,
      fingers[ids[0]].y - fingers[ids[1]].y);
  }

  /* only presses on the open middle: the panels' own keep theirs */
  function listen() {
    var panel = document.getElementById && document.getElementById('garage-panel');
    if (listening || !panel || !panel.addEventListener) return;
    listening = true;
    panel.style.touchAction = 'none';
    panel.addEventListener('pointerdown', function (e) {
      if (e.target === panel) fingers[e.pointerId] = { x: e.clientX, y: e.clientY };
    });
    window.addEventListener('pointermove', function (e) {
      var was = fingers[e.pointerId];
      if (!was) return;
      var before = span(), dx = e.clientX - was.x, dy = e.clientY - was.y;
      was.x = e.clientX;
      was.y = e.clientY;
      if (before) zoom(before / (span() || before));
      else turn(-dx, dy);
    });
    function lift(e) { delete fingers[e.pointerId]; }
    window.addEventListener('pointerup', lift);
    window.addEventListener('pointercancel', lift);
    panel.addEventListener('wheel', function (e) {
      if (e.target !== panel) return;
      e.preventDefault();
      zoom(Math.exp(clamp(e.deltaY, -100, 100) * 0.0015));
    }, { passive: false });
    panel.addEventListener('dblclick', function (e) { if (e.target === panel) refocus(); });
    button = document.createElement('button');
    button.id = 'workshop-refocus';
    button.type = 'button';
    button.className = 'ws-btn';
    button.textContent = 'Reset view';
    button.hidden = true;
    button.addEventListener('click', refocus);
    var head = document.getElementById('workshop-head');
    if (head) head.insertBefore(button, document.getElementById('garage-close'));
  }

  /* every frame the workshop is open; building is the garage's middle, view
     a category's own place to look from, state what is being worked on */
  function update(mesh, building, view, state, time) {
    var camera = RC.camera && RC.camera.camera;
    if (!camera) return;
    if (!mesh || Math.hypot(mesh.position.x - building.x, mesh.position.z - building.z) > REACH) {
      release();
      return;
    }
    if (!saved) {
      saved = { camera: camera, position: camera.position.clone(),
        quaternion: camera.quaternion.clone(), fov: camera.fov };
    }
    showWhole(mesh);
    listen();
    var h = mesh.rotation.y;
    var fx = -Math.sin(h), fz = -Math.cos(h), sx = -fz, sz = fx;
    /* stand by the office wall and look across the floor: the other bay, its
       lift and the car on it are behind */
    if (sx * (building.x - mesh.position.x) + sz * (building.z - mesh.position.z) > 0) {
      sx = -sx;
      sz = -sz;
    }
    function point(f, s, u) {
      return new THREE.Vector3(mesh.position.x + fx * f + sx * s,
        mesh.position.y + u, mesh.position.z + fz * f + sz * s);
    }
    var w = window.innerWidth, ht = window.innerHeight;
    var upright = w <= 700 && ht > w;
    var left = upright ? 0 : px('workshop-rail', 'left'), right = upright ? 0 : px('workshop-pane', 'right');
    var top = px(upright ? 'workshop-rail' : 'workshop-head', 'top'), bottom = px('workshop-tray', 'bottom');
    /* narrow: the comparison opens over the choices, and the car goes above it */
    if (w <= 700) bottom = Math.max(bottom, px('workshop-pane', 'bottom'));
    var open = Math.max(0.35, (w - left - right) / w);
    var tall = Math.max(0.35, (ht - top - bottom) / ht);

    /* where to be: a point looked at, and az, el and distance from it */
    var want;
    if (view && !view.points) {
      var at = view.at || { forward: 0, side: 0, up: 0.6 };
      if (view.atWorld) {
        var rx = view.atWorld.x - mesh.position.x, rz = view.atWorld.z - mesh.position.z;
        at = { forward: rx * fx + rz * fz, side: rx * sx + rz * sz, up: view.atWorld.y - mesh.position.y };
      }
      var forward = view.forward, side = view.side, up = view.up;
      if (view.offset) {
        forward = at.forward + view.offset.forward;
        side = at.side + view.offset.side;
        up = at.up + view.offset.up;
      }
      var d = [forward - at.forward, side - at.side, up - at.up];
      var len = Math.hypot(d[0], d[1], d[2]);
      want = { f: at.forward, s: at.side, u: at.up, az: Math.atan2(d[1], d[0]) / RAD,
        el: Math.asin(d[2] / len) / RAD, far: len,
        /* wide enough for the car across the open width, and for its height */
        fov: view.fov || Math.max(46, Math.min(92,
          2 * Math.atan(Math.max(0.56 / (open * camera.aspect), 0.31 / tall)) / RAD)) };
    } else {
      mesh.updateWorldMatrix(true, true);
      var across = function (p) { return [p.x * fx + p.z * fz, p.x * sx + p.z * sz, p.y]; };
      var inCar = function (node, world) {
        return across((world || node.getWorldPosition(new THREE.Vector3())).sub(mesh.position));
      };
      var focus = view ? RC.workshopFocus.part(view.points.map(function (p) {
        return inCar(null, p.clone());
      }), across(view.face)) : RC.workshopFocus.of(mesh, state, inCar);
      var mid = [0, 1, 2].map(function (k) { return (focus.min[k] + focus.max[k]) / 2; });
      var tan = Math.tan(focus.fov * RAD / 2);
      want = { f: mid[0], s: mid[1], u: mid[2], az: focus.az, el: focus.el, fov: focus.fov,
        far: distance(focus, mid, tan * camera.aspect * open, tan * tall), inside: focus.inside };
    }
    want.az += look.az;
    want.el = clamp(want.el + look.el, -2, 70);
    want.far *= look.zoom;

    /* the short way round the car, never through it */
    var t = time === undefined ? Date.now() / 1000 : time;
    if (!now || now.mesh !== mesh) now = Object.assign({ mesh: mesh, t: t }, want);
    var k = 1 - Math.exp(-EASE * clamp(t - now.t, 0, 0.1));
    now.t = t;
    now.inside = !!want.inside;
    now.az += ((((want.az - now.az) % 360) + 540) % 360 - 180) * k;
    ['f', 's', 'u', 'el', 'far', 'fov'].forEach(function (key) {
      now[key] += (want[key] - now[key]) * k;
    });

    var size = mesh.userData && mesh.userData.size || { x: 1.8, z: 4.5, height: 1.45 };
    var back = direction(now.az, now.el);
    var from = point(now.f, now.s, now.u);
    var towards = point(now.f + back[0], now.s + back[1], now.u + back[2]).sub(from);
    var far = Math.min(now.far, room(from, towards, building));
    if (!now.inside) {
      /* and outside the car's own skin, whatever the walls say */
      var out = 100, half = [size.z / 2 + 0.3, size.x / 2 + 0.3];
      [now.f, now.s].forEach(function (c, i) {
        if (Math.abs(back[i]) > 1e-6) out = Math.min(out, ((back[i] > 0 ? half[i] : -half[i]) - c) / back[i]);
      });
      var roof = (size.height || 1.45) + 0.25;
      if (back[2] > 1e-6) out = Math.min(out, (roof - now.u) / back[2]);
      far = Math.max(far, out, 0.5);
    } else {
      /* the local cutaway leaves room between the panels for this view */
      far = Math.max(far, 0.35);
    }
    camera.position.copy(point(now.f + back[0] * far, now.s + back[1] * far, now.u + back[2] * far));
    camera.up.set(0, 1, 0);
    camera.lookAt(from);
    /* a wall in the way: widen the lens by what could not be stepped back */
    var near = Math.min(1.2, far * 0.35);      /* the near side of it grows fastest */
    camera.fov = Math.min(92, 2 * Math.atan(Math.tan(now.fov * RAD / 2) *
      Math.max(1, (now.far - near) / (far - near))) / RAD);
    /* the middle of the picture goes to the middle of the open window */
    if (camera.setViewOffset) {
      camera.setViewOffset(w, ht, (right - left) / 2, (bottom - top) / 2, w, ht);
    }
    camera.updateProjectionMatrix();
  }

  /* outside: it has the camera, whatever view he drives with */
  return { update: update, release: release, turn: turn, zoom: zoom, refocus: refocus,
    cutaway: function () { return !!(saved && now && now.inside); },
    outside: function () { return !!saved; } };
})();
