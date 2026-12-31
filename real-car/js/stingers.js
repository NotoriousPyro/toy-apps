/* Real Car — tyre strips in a chase. At three stars, once he has been
 * driving from them for a few seconds, a cruiser waits on the verge far up
 * his road and its officer lays a strip across the whole road, both
 * directions, so only braking, turning off or the pavement gets by. They take it in as soon as he is past, or the chase ends.
 *
 * RC.stingers = { update(dt, chase), busy(), reset(), deployment,
 *   around(v) where a police car off the lanes should aim to miss it,
 *   obstacle() the laid strip as a box, ahead(v) true when v runs at it }
 * police.js calls update once a frame after the vehicles have moved, with
 * chase = { wanted, driving, speed, pos, place(want, least), block(mesh,
 * x, z, fx, fz), unblock(entry), unseen(entry) }. */
window.RC = window.RC || {};
RC.stingers = (function () {
  'use strict';

  var STARS = 3;
  var SUSTAIN = 3;        /* s of flight before the first one */
  var MOVING = 7;         /* m/s: slower is no flight */
  /* m up the road, the farthest that fits: in the haze, or on a short street
     still near enough to lay it and far enough to steer round it */
  var AHEAD = [210, 170, 135, 105], SPAN = 30;
  var AGAIN = 30;         /* s from one gone to the next */
  var EDGE = 0.1;         /* m of asphalt left bare at either edge */
  var run = 0, wait = 0, look = 0, now = null, due = false;

  /* is there room for a car or a man there */
  function free(x, z, r) { return !RC.car.solidsNear(x, z, r).length; }

  function deploy(chase) {
    for (var i = 0; i < AHEAD.length; i++) if (lay(chase, chase.place(AHEAD[i], AHEAD[i] - SPAN))) return true;
    return false;
  }

  function lay(chase, spot) {
    if (!spot || !RC.models.stinger || !RC.models.vehicles) return false;
    var f = { x: spot.fx, z: spot.fz }, r = { x: -spot.fz, z: spot.fx };
    var half = ((RC.roads && RC.roads.widths && RC.roads.widths[spot.cls]) || 12) / 2;
    var kerb = half - EDGE;
    function at(out, on) {
      return { x: spot.x + r.x * out + f.x * on, z: spot.z + r.z * out + f.z * on };
    }
    var park = at(half + 1.7, 9), stand = at(half + 0.7, 0), from = at(half + 0.6, 1.5);
    if (!free(park.x, park.z, 1.4) || !free(stand.x, stand.z, 0.4)) return false;
    var scene = RC.core.scene;
    var mesh = RC.models.vehicles.cruiser();
    mesh.position.set(park.x, 0, park.z);
    mesh.rotation.y = spot.ang;
    mesh.userData.roadblock = true;
    mesh.userData.sirenActive = true;
    scene.add(mesh);
    var kerbEnd = at(kerb, 0);
    var strip = RC.models.stinger.create(scene, { x: kerbEnd.x, z: kerbEnd.z,
      dx: -r.x, dz: -r.z, length: kerb * 2, from: from });
    strip.deploy();
    now = { x: spot.x, z: spot.z, f: f, r: r, kerb: kerb, strip: strip,
      contacts: RC.stingerContact.create(strip), age: 0, punctures: 0,
      car: chase.block(mesh, park.x, park.z, f.x, f.z) };
    return true;
  }

  /* where (x, z) is: on metres past the strip, out to the right of the road */
  function place(x, z) {
    return { on: (x - now.x) * now.f.x + (z - now.z) * now.f.z,
      out: (x - now.x) * now.r.x + (z - now.z) * now.r.z };
  }

  /* No lane is left, so everybody on the road brakes short of it, from
     either side. Police on their way steer themselves. */
  function hold(on) {
    var list = (RC.traffic && RC.traffic.vehicles) || [];
    for (var i = 0; i < list.length; i++) {
      var v = list[i];
      var q = place(v.x, v.z), way = v.fx * now.f.x + v.fz * now.f.z;
      var gap = way > 0 ? -q.on : q.on;       /* m it still has to the strip */
      if (on && !v.dead && !(v.type === 'cruiser' && v.mesh.userData.sirenActive) &&
          Math.abs(way) > 0.7 && gap > 0 && gap < 45 && Math.abs(q.out) < now.kerb + 1) {
        v.passCap = Math.sqrt(2 * 5 * Math.max(0, gap - 8));
        v.stingerHeld = true;
      } else if (v.stingerHeld) {
        v.passCap = null;
        v.stingerHeld = false;
      }
    }
  }

  /* police off the lanes go by on the pavement across from the officer */
  function around(v) {
    if (!now || !now.strip.line()) return null;
    var q = place(v.x, v.z);
    if (q.on < -60 || q.on > 3 || Math.abs(q.out) > now.kerb + 3) return null;
    var on = Math.max(-6, Math.min(4, q.on + 16)), out = -(now.kerb + 1.8);
    return { x: now.x + now.r.x * out + now.f.x * on, z: now.z + now.r.z * out + now.f.z * on };
  }

  function obstacle() {
    if (!now || !now.strip.line()) return null;
    return { x: now.x, z: now.z,
      heading: Math.atan2(-now.f.x, -now.f.z), hx: now.kerb, hz: 0.4 };
  }

  function ahead(v) {
    if (!now || !now.strip.line() || v.fx * now.f.x + v.fz * now.f.z < 0.7) return false;
    var q = place(v.x, v.z);
    return q.on < 0 && q.on > -55 && Math.abs(q.out) < now.kerb + 1;
  }

  function remove(chase) {
    hold(false);
    now.strip.dispose();
    if (chase) chase.unblock(now.car);
    now = null;
    wait = AGAIN;
  }

  function update(dt, chase) {
    var wanted = chase.wanted >= STARS;
    due = false;
    if (!now) {
      if (!wanted) { run = 0; wait = 0; return; }
      wait = Math.max(0, wait - dt);
      var fleeing = chase.driving && chase.speed > MOVING;
      run = fleeing ? run + dt : Math.max(0, run - dt);
      due = fleeing && !wait;
      look -= dt;
      if (run < SUSTAIN || wait || !fleeing || look > 0) return;
      look = 0.5;
      deploy(chase);
      return;
    }
    var p = chase.pos;
    var past = (p.x - now.x) * now.f.x + (p.z - now.z) * now.f.z;
    var far = Math.hypot(p.x - now.x, p.z - now.z);
    now.age += dt;
    now.strip.update(dt);
    now.punctures += now.contacts.update();
    var phase = now.strip.state;
    /* over it, turned away from it, given up or off the hook */
    if (!wanted || !chase.driving && far > 40 || past > 4 || far > AHEAD[0] + 120 || now.age > 40) {
      now.strip.retrieve();
    }
    var laid = !!now.strip.line();
    hold(laid || phase === 'walking' || phase === 'laying');
    /* gone once nobody can see it go */
    if (phase === 'recovered' && chase.unseen(now.car)) {
      run = 0;
      remove(chase);
    }
  }

  return {
    update: update,
    around: around, obstacle: obstacle, ahead: ahead,
    /* road blocks wait while a strip is out or on its way */
    busy: function () { return !!now && now.strip.state !== 'recovered' || due; },
    reset: function (chase) {
      run = wait = look = 0;
      due = false;
      if (now) remove(chase);
      wait = 0;
    },
    get deployment() { return now; }
  };
})();
