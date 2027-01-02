/* Real Car — taking an army tank from its crew.
 *
 * RC.tankEntry = { reach(pos), update(dt, figure, rig, state), cancel(),
 *                  reset(), hint(), active }
 *
 * A tank that stands still can be climbed from either side: up the skirt
 * onto the deck, up to the commander's hatch, where he fights back and has
 * to be dragged out by pressing again and again. Both men then run, and he
 * drops in and drives it (tank-drive.js). From the first step up the army
 * no longer moves or aims it; if the climb fails they have it back. */
window.RC = window.RC || {};
RC.tankEntry = (function () {
  'use strict';

  var REACH = 1.7, STILL = 1.5;        /* m from the hull; m/s */
  var CLIMB = 2.4, OPEN = 0.6, DROP = 1.1;   /* s */
  var FIGHT = 6, PULLS = 6, SLIP = 0.35;     /* s he holds out; presses; lost a second */
  var THROW = 0.9, RUN = 4.4, GONE = 7;
  var trip = null, crew = [], idle = [], prompt = null, button = null, tip = null, bar = null, cap = null;

  function ease(k) { k = Math.max(0, Math.min(1, k)); return k * k * (3 - 2 * k); }
  function V(x, y, z) { return new THREE.Vector3(x, y, z); }

  /* a point of the hull: right of it, above the ground, towards the stern */
  function hull(tank, x, y, z) {
    var s = tank.state, c = Math.cos(s.heading), n = Math.sin(s.heading);
    return V(s.pos.x + x * c + z * n, s.pos.y + y, s.pos.z - x * n + z * c);
  }

  function hatchAt(tank) {
    tank.group.updateMatrixWorld(true);
    return tank.turret.localToWorld(V(tank.hatch.x, tank.hatch.y, tank.hatch.z));
  }

  /* the army tank beside pos that can be climbed, and on which side */
  function nearest(pos) {
    var units = (RC.armyResponse && RC.armyResponse.units) || [];
    for (var i = 0; i < units.length; i++) {
      var tank = units[i].tank, s = tank.state;
      if (Math.abs(s.speed) > STILL || RC.car.health.state(tank.group) !== 'ok') continue;
      var dx = pos.x - s.pos.x, dz = pos.z - s.pos.z;
      var x = dx * Math.cos(s.heading) - dz * Math.sin(s.heading);
      var z = dx * Math.sin(s.heading) + dz * Math.cos(s.heading);
      if (Math.abs(x) - tank.bounds.halfWidth > REACH ||
          Math.abs(z) - tank.bounds.halfLength > REACH) continue;
      return { unit: units[i], tank: tank, side: x < 0 ? -1 : 1 };
    }
    return null;
  }

  function reach(pos) {
    if (trip || RC.arrest.active || RC.player.down) return null;
    var found = nearest(pos);
    return found && { text: 'Climb aboard', run: function () { begin(found); } };
  }

  /* one of the crew: a man in olive with a helmet */
  function man() {
    var m = idle.pop() || build();
    m.walk = m.run = null;
    m.t = 0;
    m.group.rotation.set(0, 0, 0);
    crew.push(m);
    return m;
  }

  function build() {
    var chars = RC.models.characters;
    var group = chars.officer() || chars.pedestrian(1);
    var rig = RC.pedestrians && RC.pedestrians.rigWalker(group);
    group.traverse(function (o) {
      if (!o.isMesh || !o.material || !o.material.color) return;
      o.material = o.material.clone();
      o.material.color.set('#97a56c');
    });
    var helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.15, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
      new THREE.MeshStandardMaterial({ color: '#4a5234', roughness: 0.8 }));
    var top = new THREE.Box3().setFromObject(group).max.y;
    helmet.position.set(0, isFinite(top) ? top - 0.1 : 1.65, 0);
    group.updateMatrixWorld(true);
    var head = rig && rig.spine;
    group.add(helmet);
    if (head) head.attach(helmet);
    group.visible = false;
    RC.core.scene.add(group);
    return { group: group, rig: rig, walk: null, run: null, t: 0 };
  }

  /* Both men are made and drawn once while the game loads, so that the
     first climb holds no frame up. */
  function warmUp(cam) {
    if (idle.length || crew.length || !RC.core.renderer) return;
    idle = [build(), build()];
    cap = cap || lid();
    cap.hole.visible = true;
    cap.hinge.position.copy(RC.car.state.pos);
    RC.core.scene.add(cap.hinge);
    idle.forEach(function (m) {
      m.group.visible = true;
      m.group.position.copy(RC.car.state.pos);
    });
    RC.core.renderer.render(RC.core.scene, cam);
    idle.forEach(function (m) { m.group.visible = false; });
    RC.core.scene.remove(cap.hinge);
    cap.hinge.position.set(0.55, 0.965, 0.62);
  }

  function lid() {
    var hinge = new THREE.Group();
    var paint = new THREE.MeshStandardMaterial({ color: '#59603f', roughness: 0.8, metalness: 0.2 });
    var cover = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.06, 18), paint);
    cover.position.z = -0.27;
    cover.castShadow = true;
    var hole = new THREE.Mesh(new THREE.CircleGeometry(0.25, 18),
      new THREE.MeshBasicMaterial({ color: 0x0b0c08 }));
    hole.rotation.x = -Math.PI / 2;
    hole.position.set(0, -0.015, -0.27);
    hinge.add(cover, hole);
    hinge.position.set(0.55, 0.965, 0.62);
    return { hinge: hinge, hole: hole,
      open: function (k) { cover.position.set(0, Math.sin(k * 1.9) * 0.27, -Math.cos(k * 1.9) * 0.27);
        cover.rotation.x = k * 1.9; hole.visible = k > 0.05; } };
  }

  function begin(found) {
    var tank = found.tank, ps = RC.player.state;
    RC.armyResponse.capture(found.unit);
    tank.state.speed = 0;
    tank.update(0);
    RC.weapons.cancelFire();
    trip = { unit: found.unit, tank: tank, side: found.side, phase: 'climb', t: 0,
      from: V(ps.pos.x, RC.car.groundHeight(ps.pos.x, ps.pos.z), ps.pos.z),
      pulled: 0, lid: cap || (cap = lid()), mode: RC.camera.getMode(), view: null };
    trip.lid.open(0);
    if (prompt) prompt.style.display = 'none';
    tank.turret.add(trip.lid.hinge);
    RC.camera.setMode('chase');
    var cam = RC.camera.camera;
    trip.view = { pos: cam.position.clone(), rot: cam.quaternion.clone() };
    trip.commander = man();
    trip.driver = man();
  }

  /* ---------- the fight at the hatch ---------- */

  function press() {
    if (trip && trip.phase === 'fight') trip.pulled += 1;
  }

  function say(text, pull) {
    if (!prompt) {
      prompt = document.createElement('div');
      prompt.id = 'tank-struggle';
      prompt.className = 'shop-msg';
      prompt.setAttribute('role', 'alert');
      button = document.createElement('button');
      button.type = 'button';
      button.style.cssText = 'display:block;margin:8px auto 0;min-width:180px;min-height:48px;' +
        'font:bold 17px sans-serif;color:#fff;background:#b4461f;border:1px solid #ffffff70;' +
        'border-radius:10px;touch-action:manipulation;pointer-events:auto';
      button.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        e.stopPropagation();
        press();
      });
      tip = document.createElement('span');
      prompt.appendChild(tip);
      var rail = document.createElement('div');
      rail.style.cssText = 'height:8px;margin-top:8px;border-radius:4px;background:#45566a;overflow:hidden';
      bar = document.createElement('div');
      bar.style.cssText = 'height:100%;width:0;background:#70e6bb';
      rail.appendChild(bar);
      prompt.appendChild(rail);
      prompt.appendChild(button);
      document.body.appendChild(prompt);
    }
    tip.textContent = text;
    /* the fight is at the middle of the screen: keep the words under it */
    prompt.style.top = pull ? '80%' : '';
    button.textContent = pull || '';
    button.style.display = bar.parentNode.style.display = pull ? 'block' : 'none';
    prompt.style.display = text ? '' : 'none';
  }

  /* what the screen offers while he stands beside one */
  function hint() {
    if (trip) return;
    var ps = RC.player.state;
    var there = ps.mode === 'foot' && !RC.player.touch() && reach(ps.pos);
    if (there) say('Press F to climb aboard the tank');
    else if (prompt) prompt.style.display = 'none';
  }

  window.addEventListener('keydown', function (e) {
    if (!trip || RC.app.getState() !== 'play') return;
    if (['KeyF', 'Space', 'Enter'].indexOf(e.code) === -1) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) press();
  }, true);

  /* ---------- posing ---------- */

  function limbs(rig, lift, bend, arms, elbows, lean) {
    ['L', 'R'].forEach(function (n, i) {
      rig['leg' + n].rotation.set(lift[i], 0, 0);
      rig['knee' + n].rotation.set(bend[i], 0, 0);
      rig['foot' + n].rotation.set(-(lift[i] + bend[i]), 0, 0);
      rig['arm' + n].rotation.set(arms, 0, i ? 0.12 : -0.12);
      rig['elbow' + n].rotation.set(elbows, 0, 0);
    });
    rig.spine.rotation.set(-lean, 0, 0);
  }

  function hands(figure, rig, at, spread, weight) {
    if (!weight || !RC.models.characters.reachGrip) return;
    figure.updateMatrixWorld(true);
    var right = V(1, 0, 0).applyQuaternion(figure.quaternion);
    [-1, 1].forEach(function (side) {
      var n = side < 0 ? 'L' : 'R';
      var grip = at.clone().addScaledVector(right, side * spread);
      RC.models.characters.reachGrip(rig['arm' + n], rig['elbow' + n], rig['palm' + n],
        rig.spine.worldToLocal(grip), side, weight);
    });
  }

  function facing(from, to) { return Math.atan2(from.x - to.x, from.z - to.z); }

  /* his hips at `hip`, turned to yaw */
  function stand(figure, hip, yaw) {
    figure.position.set(hip.x, hip.y - 0.79, hip.z);
    figure.rotation.set(0, yaw, 0);
  }

  function places(t) {
    var tank = t.tank, w = tank.bounds.halfWidth, s = t.side, hatch = hatchAt(tank);
    var beside = hull(tank, s * (w + 0.4), 0, 0.2);
    beside.y = RC.car.groundHeight(beside.x, beside.z);
    var out = hull(tank, s, 0, 0).sub(hull(tank, 0, 0, 0));
    /* astern of the hatch, so both men are seen from the side */
    var kneel = hatch.clone().addScaledVector(hull(tank, 0, 0, 1).sub(hull(tank, 0, 0, 0)), 0.72)
      .addScaledVector(out, 0.2);
    kneel.y = hatch.y + 0.3;
    return { hatch: hatch, out: out, beside: beside, kneel: kneel,
      edge: hull(tank, s * (w + 0.05), 1.75, 0.3), deck: hull(tank, s * 1.25, 2.15, 0.45) };
  }

  function climb(t, at, figure, rig) {
    var up = V(0, 0.79, 0), k = t.t / CLIMB;
    var walked = t.from.clone().lerp(at.beside, ease(k / 0.18)).add(up);
    var hip = walked.clone().lerp(at.edge, ease((k - 0.18) / 0.32))
      .lerp(at.deck, ease((k - 0.5) / 0.22)).lerp(at.kneel, ease((k - 0.72) / 0.28));
    stand(figure, hip, facing(at.beside, hull(t.tank, 0, 0, 0.2)));
    if (!rig) return;
    var high = Math.sin(Math.PI * Math.max(0, Math.min(1, (k - 0.16) / 0.56)));
    var down = ease((k - 0.74) / 0.26);
    limbs(rig, [high * 1.9 + down * 1.5, high * 0.5 + down * 0.3],
      [-high * 1.9 - down * 2.1, -high * 0.9 - down * 1.7], 0.3, 0.5, high * 0.6 + down * 0.35);
    var rail = k < 0.55 ? hull(t.tank, t.side * t.tank.bounds.halfWidth, 1.55, 0.3) :
      at.hatch.clone().addScaledVector(at.out, 0.3);
    hands(figure, rig, rail, 0.3, ease((k - 0.1) / 0.14) * (1 - ease((k - 0.93) / 0.07) * 0.5));
  }

  /* the commander stands in the hatch; `out` 0..1 is how far he is dragged */
  function held(t, at, out, shake) {
    var m = t.commander, c = m.group;
    var hip = at.hatch.clone().addScaledVector(at.out, out * 0.3);
    hip.y += -0.12 + out * 0.42;
    stand(c, hip, facing(at.hatch, at.kneel) + Math.sin(shake * 9) * 0.25);
    c.visible = true;
    if (!m.rig) return;
    limbs(m.rig, [0.2, 0], [-0.3, -0.2], 1.2, 0.5, 0.15 + out * 0.35 + Math.sin(shake * 7) * 0.12);
    var chest = at.kneel.clone();
    chest.y += 0.35;
    hands(c, m.rig, chest, 0.2, 0.9);
  }

  function fight(t, at, figure, rig) {
    var k = Math.min(1, t.pulled / PULLS), tug = Math.sin(t.t * 8) * 0.06;
    var hip = at.kneel.clone().addScaledVector(at.out, k * 0.25 + tug);
    hip.y += k * 0.2;
    stand(figure, hip, facing(at.kneel, at.hatch));
    held(t, at, k, t.t);
    if (!rig) return;
    limbs(rig, [1.5 - k * 0.6, 0.3], [-2.1 + k * 0.8, -1.7], 1.3, 0.4, 0.45 - k * 0.55);
    var collar = t.commander.group.position.clone();
    collar.y += 1.3;
    hands(figure, rig, collar, 0.17, 1);
  }

  /* thrown off the turret: an arc down to the ground, then up and away */
  function thrown(m, from, to, dt) {
    m.t += dt;
    var k = Math.min(1, m.t / THROW), g = m.group;
    g.position.lerpVectors(from, to, k);
    g.position.y += Math.sin(Math.PI * k) * 0.7 - (1 - k) * 0.79;
    g.rotation.set(Math.sin(Math.PI * k) * 1.3, facing(from, to), 0);
    g.visible = true;
    if (m.rig) limbs(m.rig, [1.1 * (1 - k), 0.5 * (1 - k)], [-1.4 * (1 - k), -0.8 * (1 - k)],
      2.2 * (1 - k), 0.3, 0.2);
    if (k < 1) return;
    m.run = V(to.x - from.x, 0, to.z - from.z).normalize();
    g.rotation.set(0, Math.atan2(-m.run.x, -m.run.z), 0);
    if (RC.gait) m.walk = RC.gait.make(m.rig, g);
  }

  function drop(m) {
    m.group.visible = false;
    var i = crew.indexOf(m);
    if (i < 0) return;
    crew.splice(i, 1);
    idle.push(m);
  }

  /* the men who have got down run for it */
  function flee(dt) {
    crew.slice().forEach(function (m) {
      if (!m.run) return;
      m.t += dt;
      var p = m.group.position;
      p.addScaledVector(m.run, RUN * dt);
      p.y = RC.car.groundHeight(p.x, p.z);
      if (m.walk) m.walk.step(dt, p.x, p.y, p.z, m.group.rotation.y, RC.car.groundHeight);
      if (m.t > GONE) drop(m);
    });
  }

  function camera(t, at) {
    var cam = RC.camera.camera;
    var focus = hull(t.tank, t.side * 0.4, 2.6, 0.5);
    cam.position.copy(focus).addScaledVector(at.out, 5.2)
      .add(hull(t.tank, 0, 0, 1).sub(hull(t.tank, 0, 0, 0)));
    cam.position.y += 1.5;
    cam.lookAt(focus);
    var k = ease(t.total / 0.6);
    cam.position.lerp(t.view.pos, 1 - k);
    cam.quaternion.slerp(t.view.rot, 1 - k);
  }

  function next(t, phase) { t.phase = phase; t.t = 0; }

  /* the crew keep it: he lands beside it and they drive on */
  function cancel(why) {
    if (!trip) return;
    var t = trip, at = places(t);
    trip = null;
    crew.slice().forEach(drop);
    t.tank.turret.remove(t.lid.hinge);
    if (prompt) prompt.style.display = 'none';
    RC.camera.setMode(t.mode);
    RC.player.alight(at.beside, t.tank.state.heading);
    RC.armyResponse.release(t.unit);
    if (why) RC.hud.flash(why);
  }

  function update(dt, figure, rig, state) {
    var t = trip;
    if (!t) return;
    if (RC.arrest.active || RC.player.down) return cancel();
    t.t += dt;
    t.total = (t.total || 0) + dt;
    var at = places(t);
    state.pos.set(at.beside.x, state.pos.y, at.beside.z);
    state.heading = facing(at.beside, hull(t.tank, 0, 0, 0.2));
    camera(t, at);
    var c = t.commander, d = t.driver;

    if (t.phase === 'climb') {
      climb(t, at, figure, rig);
      if (t.t >= CLIMB) next(t, 'open');
    } else if (t.phase === 'open') {
      t.lid.open(ease(t.t / OPEN));
      stand(figure, at.kneel, facing(at.kneel, at.hatch));
      var rise = at.hatch.clone();
      rise.y -= 1 - ease(t.t / OPEN) * 0.88;
      stand(c.group, rise, facing(at.hatch, at.kneel));
      c.group.visible = t.t > 0.15;
      if (t.t >= OPEN) {
        next(t, 'fight');
        /* it is seen: the police hear of it, and know where he is */
        RC.police.report('carJacking', { movingCar: true, x: state.pos.x, z: state.pos.z });
      }
    } else if (t.phase === 'fight') {
      t.pulled = Math.max(0, t.pulled - SLIP * dt);
      fight(t, at, figure, rig);
      say('The commander is fighting back. Drag him out!',
        RC.player.touch() ? 'Pull' : 'Pull · tap F or Space');
      bar.style.width = Math.min(100, t.pulled / (PULLS - 1) * 100) + '%';
      if (t.pulled >= PULLS - 1) {
        t.from = c.group.position.clone().add(V(0, 0.79, 0));
        t.to = at.beside.clone().addScaledVector(at.out, 1.3)
          .add(hull(t.tank, 0, 0, 1.8).sub(hull(t.tank, 0, 0, 0)));
        say('');
        next(t, 'drop');
      } else if (t.t >= FIGHT) cancel('The commander threw you off');
    } else if (t.phase === 'drop') {
      if (!c.run) thrown(c, t.from, t.to, dt);
      /* the driver bails out of his own hatch, down the other side */
      var front = hull(t.tank, 0, 1.6, -1.55);
      var off = hull(t.tank, -t.side * (t.tank.bounds.halfWidth + 1), 0, -2);
      off.y = RC.car.groundHeight(off.x, off.z);
      if (t.t > 0.25 && !d.run) thrown(d, front, off, dt);
      var sink = ease((t.t - 0.15) / (DROP - 0.3));
      var hip = at.kneel.clone().lerp(at.hatch, ease(t.t / 0.3));
      hip.y += Math.sin(Math.PI * Math.min(1, t.t / 0.4)) * 0.25 - sink * 1.25;
      stand(figure, hip, facing(at.kneel, at.hatch));
      if (rig) limbs(rig, [0.4, 0.2], [-0.6, -0.4], 1.1, 0.5, 0.25);
      t.lid.open(1 - ease((t.t - DROP + 0.2) / 0.2));
      if (t.t >= DROP && d.run) {
        trip = null;
        t.tank.turret.remove(t.lid.hinge);
        RC.camera.setMode(t.mode);
        RC.tankDrive.take(t.tank);
      }
    }
  }

  function reset() {
    if (trip) {
      trip.tank.turret.remove(trip.lid.hinge);
      RC.car.removeDynamicStatic(trip.tank.group);
      trip.tank.dispose();
      trip = null;
    }
    crew.slice().forEach(drop);
    if (prompt) prompt.style.display = 'none';
  }

  return { reach: reach, update: update, cancel: cancel, reset: reset, hint: hint,
    flee: flee, press: press, warmUp: warmUp,
    get active() { return !!trip; } };
})();
